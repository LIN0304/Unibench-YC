//! `unibench import-release`: build score datasets from release specs.
//!
//! A release spec, `data/releases/<name>.json`, describes one retained official report: the
//! snapshot and the SHA-256 it was reviewed at, the source's identity, and every model
//! column, benchmark row and condition of the score tables to import. The importer writes
//! `data/scores/<name>.json`, which the dashboard loads with every other score dataset.
//! data/releases/README.md describes the format; `--tables` prints a snapshot's tables as
//! this importer reads them, for a spec to quote.
//!
//! Nothing is inferred and nothing is combined. Each cell becomes one observation that keeps
//! its published text, labels and coordinates; a missing cell stays missing. Changed snapshot
//! bytes, a changed header or row, an unknown spec key and a cell outside the value grammar
//! all stop the import. No network access.

use super::import_deepseek::TRAILING_PARENTHETICAL;
use super::import_frontier::{Importer, Table, TableParser, domain, py_float, slug};
use super::{glob_suffix, sha256_hex};
use crate::args::{Kind, Opt, Spec};
use crate::fsio::{decode_utf8, path_exists, project_root, read_bounded, read_bytes, read_text, write_atomic};
use crate::py::json::{self, Dict, Dump, Value};
use crate::py::text::{self, repr_str};
use crate::py::{Exc, PyErr, PyResult, html};
use crate::pydict;
use indexmap::IndexMap;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::LazyLock;

const SPEC: Spec = Spec {
    prog: "unibench import-release",
    description: "Build score datasets from release specs: a retained official report and a declarative description of its score tables. Every model column, benchmark row and condition comes from the spec; nothing is inferred or combined. No network access.",
    abbrev: false,
    options: &[
        Opt { flag: "--spec", kind: Kind::Text, help: Some("import one spec in data/releases instead of all of them") },
        Opt {
            flag: "--check",
            kind: Kind::Switch,
            help: Some("compare each dataset with its spec instead of writing it"),
        },
        Opt {
            flag: "--tables",
            kind: Kind::Text,
            help: Some("print the tables of a retained HTML snapshot as the importer reads them, and nothing else"),
        },
    ],
};

/// Where specs live under the project root.
pub const SPECS: &str = "data/releases";
/// Where datasets go: every `*.json` here is a score dataset the dashboard loads.
pub const DATASETS: &str = "data/scores";
/// The spec format this importer reads.
pub const SCHEMA: &str = "unibench.release-spec.v1";
/// The capability domains a row may name: the ontology's `domains` (src/data/ontology.ts).
pub const DOMAINS: [&str; 14] = [
    "coding",
    "agents",
    "reasoning",
    "knowledge",
    "science",
    "multimodal",
    "language",
    "safety",
    "professional",
    "retrieval",
    "efficiency",
    "robotics",
    "mathematics",
    "creative",
];
/// Cells that mean "not reported" unless a table lists its own.
const DEFAULT_MISSING: [&str; 3] = ["\u{2014}", "\u{2013}", "-"];
const MAX_SNAPSHOT: usize = 20 * 1024 * 1024;

static SLUG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[a-z0-9]+(?:-[a-z0-9]+)*\z").unwrap());
static SHA256: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9a-f]{64}\z").unwrap());
static DATE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^([0-9]{4})-([0-9]{2})-([0-9]{2})\z").unwrap());
/// A retrieval time with its time zone, as snapshot metadata records it.
static TIMESTAMP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^([0-9]{4}-[0-9]{2}-[0-9]{2})T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?(?:Z|[+-][0-9]{2}:[0-9]{2})\z",
    )
    .unwrap()
});
/// A published value: an optional minus sign, digits, optional decimals and an optional
/// percent sign. Anything else needs review, not a guess.
static NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(-?[0-9]+(?:\.[0-9]+)?)(%?)\z").unwrap());

/// Where an import reads specs and writes datasets.
pub struct Run {
    pub root: PathBuf,
}

impl Default for Run {
    fn default() -> Self {
        Run { root: project_root().to_path_buf() }
    }
}

struct Source {
    id: String,
    name: String,
    kind: String,
    /// None when the source gives no publication date; never a guessed one.
    published_at: Option<String>,
    release_source_url: Option<String>,
    notes: String,
    snapshot: String,
    sha256: String,
}

struct Model {
    column: String,
    id: String,
    name: String,
    provider: String,
    released_at: Option<String>,
    conditions: String,
}

struct Row {
    label: String,
    /// Reviewed and left out: a row that is not a score, such as a parameter count.
    skip: bool,
    unit: Option<String>,
    direction: Option<String>,
    domain: Option<String>,
    conditions: String,
}

struct TableSpec {
    id: String,
    index: usize,
    header: Vec<String>,
    label_columns: usize,
    unit: String,
    direction: String,
    conditions: String,
    missing: Vec<String>,
    footnotes: Vec<String>,
    rows: Vec<Row>,
}

/// One parsed spec.
struct Release {
    /// The spec's path under the root, as the dataset records it.
    spec: String,
    /// The dataset it builds.
    target: PathBuf,
    /// `target` under the root, for messages.
    target_shown: String,
    source: Source,
    models: Vec<Model>,
    /// Columns reviewed and left out: columns that are not models, such as a difference.
    skipped_columns: Vec<String>,
    tables: Vec<TableSpec>,
}

/// Prefixes an error with the file it concerns.
fn within(file: &str) -> impl Fn(PyErr) -> PyErr + '_ {
    move |error| PyErr { exc: error.exc, msg: format!("{file}: {}", error.msg) }
}

/// `json::loads`, its error naming `file`.
fn load(content: &str, file: &str) -> PyResult<Value> {
    json::loads(content).map_err(|error| within(file)(PyErr::from(error)))
}

fn is_calendar_date(value: &str) -> bool {
    let Some(parts) = DATE.captures(value) else { return false };
    let [year, month, day] = [1, 2, 3].map(|i| parts[i].parse::<u32>().unwrap_or(0));
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=days).contains(&day)
}

fn is_http_url(value: &str) -> bool {
    let rest = value.strip_prefix("https://").or_else(|| value.strip_prefix("http://"));
    rest.is_some_and(|rest| {
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        !host.is_empty() && !host.contains('@') && !value.chars().any(char::is_whitespace)
    })
}

/// One object of a spec, read strictly: a key the format does not define is an error, so
/// a misspelt key never passes as an omitted one.
struct Fields<'a> {
    dict: &'a Dict,
    at: String,
}

impl<'a> Fields<'a> {
    fn of(value: &'a Value, at: String, known: &[&str]) -> PyResult<Self> {
        let dict = value.as_dict().ok_or_else(|| PyErr::value(format!("{at} must be an object")))?;
        if let Some(key) = dict.keys().find(|key| !known.contains(&key.as_str())) {
            return Err(PyErr::value(format!("{at} has unknown key {}", repr_str(key))));
        }
        Ok(Fields { dict, at })
    }

    /// With `skip`, the entry may hold only `keep` and `skip`. Returns whether it is skipped.
    fn skipped(&self, keep: &str) -> PyResult<bool> {
        if self.optional_text("skip")?.is_none() {
            return Ok(false);
        }
        match self.dict.keys().find(|key| *key != keep && *key != "skip") {
            Some(key) => Err(self.error(key, "does not apply to a skipped entry")),
            None => Ok(true),
        }
    }

    fn path(&self, key: &str) -> String {
        format!("{}.{key}", self.at)
    }

    fn error(&self, key: &str, message: &str) -> PyErr {
        PyErr::value(format!("{} {message}", self.path(key)))
    }

    /// A required string with visible text.
    fn text(&self, key: &str) -> PyResult<String> {
        match self.dict.get(key).and_then(Value::as_str) {
            Some(value) if !text::strip(value).is_empty() => Ok(value.to_owned()),
            _ => Err(self.error(key, "must be a non-empty string")),
        }
    }

    fn optional_text(&self, key: &str) -> PyResult<Option<String>> {
        if self.dict.contains_key(key) { self.text(key).map(Some) } else { Ok(None) }
    }

    /// An optional string, empty by default: condition text, which is joined verbatim.
    fn joined_text(&self, key: &str) -> PyResult<String> {
        match self.dict.get(key) {
            None => Ok(String::new()),
            Some(Value::Str(value)) => Ok(value.clone()),
            Some(_) => Err(self.error(key, "must be a string")),
        }
    }

    fn slug(&self, key: &str) -> PyResult<String> {
        let value = self.text(key)?;
        if SLUG.is_match(&value) {
            Ok(value)
        } else {
            Err(self.error(key, "must be lowercase letters and digits joined by single hyphens"))
        }
    }

    fn date(&self, key: &str) -> PyResult<String> {
        let value = self.text(key)?;
        if is_calendar_date(&value) { Ok(value) } else { Err(self.error(key, "must be a calendar date, YYYY-MM-DD")) }
    }

    /// A required key holding null or a calendar date.
    fn nullable_date(&self, key: &str) -> PyResult<Option<String>> {
        match self.dict.get(key) {
            Some(Value::Null) => Ok(None),
            Some(_) => self.date(key).map(Some),
            None => Err(self.error(key, "is required: a calendar date, or null when the source gives none")),
        }
    }

    fn list(&self, key: &str) -> PyResult<&'a [Value]> {
        match self.dict.get(key).and_then(Value::as_list) {
            Some(items) if !items.is_empty() => Ok(items),
            _ => Err(self.error(key, "must be a non-empty list")),
        }
    }

    /// An optional list of strings (empty strings allowed), or `default`.
    fn strings(&self, key: &str, default: &[&str]) -> PyResult<Vec<String>> {
        let Some(value) = self.dict.get(key) else {
            return Ok(default.iter().map(|s| (*s).to_owned()).collect());
        };
        let items = value.as_list().ok_or_else(|| self.error(key, "must be a list of strings"))?;
        items
            .iter()
            .map(|item| item.as_str().map(str::to_owned).ok_or_else(|| self.error(key, "must be a list of strings")))
            .collect()
    }

    fn integer(&self, key: &str, default: Option<usize>, minimum: usize) -> PyResult<usize> {
        match self.dict.get(key) {
            None => default.ok_or_else(|| self.error(key, "is required")),
            Some(Value::Int(n)) => match usize::try_from(*n) {
                Ok(n) if n >= minimum => Ok(n),
                _ => Err(self.error(key, &format!("must be an integer of at least {minimum}"))),
            },
            Some(_) => Err(self.error(key, &format!("must be an integer of at least {minimum}"))),
        }
    }

    fn direction(&self, key: &str) -> PyResult<Option<String>> {
        match self.optional_text(key)? {
            Some(value) if value != "higher" && value != "lower" => {
                Err(self.error(key, "must be \"higher\" or \"lower\""))
            }
            value => Ok(value),
        }
    }
}

/// `path` under `root`, with forward slashes, or None outside it.
fn relative(path: &Path, root: &Path) -> Option<String> {
    let path = std::fs::canonicalize(path).ok()?;
    let root = std::fs::canonicalize(root).ok()?;
    let rest = path.strip_prefix(root).ok()?;
    Some(rest.components().map(|part| part.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"))
}

fn read_spec(path: &Path, run: &Run) -> PyResult<Release> {
    let content = read_text(path)?;
    let shown = relative(path, &run.root)
        .filter(|shown| shown.starts_with(&format!("{SPECS}/")) && !shown[SPECS.len() + 1..].contains('/'))
        .ok_or_else(|| PyErr::value(format!("{}: a release spec must be a file in {SPECS}", path.display())))?;
    let name = shown[SPECS.len() + 1..].strip_suffix(".json").unwrap_or_default().to_owned();
    if !SLUG.is_match(&name) {
        return Err(PyErr::value(format!(
            "{shown}: a spec's file name names its dataset; use lowercase letters and digits joined by single hyphens"
        )));
    }
    let value = load(&content, &shown)?;
    parse_spec(&value, shown.clone(), &name, run).map_err(within(&shown))
}

fn parse_spec(value: &Value, spec: String, name: &str, run: &Run) -> PyResult<Release> {
    let top = Fields::of(value, "spec".into(), &["schema", "source", "models", "tables"])?;
    if top.text("schema")? != SCHEMA {
        return Err(top.error("schema", &format!("must be {}", repr_str(SCHEMA))));
    }
    let source = top.dict.get("source").ok_or_else(|| top.error("source", "is required"))?;
    let fields = Fields::of(
        source,
        "source".into(),
        &["id", "name", "kind", "publishedAt", "releaseSourceUrl", "notes", "snapshot", "sha256"],
    )?;
    let snapshot = fields.text("snapshot")?;
    if !snapshot.starts_with("data/") || snapshot.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return Err(
            fields.error("snapshot", "must be a path under data/, such as data/frontier/raw/<date>/<name>.html")
        );
    }
    let sha256 = fields.text("sha256")?;
    if !SHA256.is_match(&sha256) {
        return Err(fields.error("sha256", "must be 64 lowercase hexadecimal digits"));
    }
    let release_source_url = fields.optional_text("releaseSourceUrl")?;
    if release_source_url.as_deref().is_some_and(|url| !is_http_url(url)) {
        return Err(fields.error("releaseSourceUrl", "must be an http(s) URL"));
    }
    let source = Source {
        id: fields.slug("id")?,
        name: fields.text("name")?,
        kind: fields.text("kind")?,
        published_at: fields.nullable_date("publishedAt")?,
        release_source_url,
        notes: fields.joined_text("notes")?,
        snapshot,
        sha256,
    };

    let (mut models, mut skipped_columns) = (Vec::new(), Vec::new());
    let (mut columns, mut ids) = (HashSet::new(), HashSet::new());
    for (i, item) in top.list("models")?.iter().enumerate() {
        let fields = Fields::of(
            item,
            format!("models[{i}]"),
            &["column", "skip", "id", "name", "provider", "releasedAt", "conditions"],
        )?;
        let column = fields.text("column")?;
        if !columns.insert(column.clone()) {
            return Err(fields.error("column", "names a column another entry already names"));
        }
        if fields.skipped("column")? {
            skipped_columns.push(column);
            continue;
        }
        let model = Model {
            column,
            id: fields.slug("id")?,
            name: fields.text("name")?,
            provider: fields.text("provider")?,
            released_at: fields.nullable_date("releasedAt")?,
            conditions: fields.joined_text("conditions")?,
        };
        if !ids.insert(model.id.clone()) {
            return Err(fields.error("id", "is another model's id"));
        }
        models.push(model);
    }

    let mut tables = Vec::new();
    let mut table_ids = HashSet::new();
    for (t, item) in top.list("tables")?.iter().enumerate() {
        let fields = Fields::of(
            item,
            format!("tables[{t}]"),
            &[
                "id",
                "index",
                "header",
                "labelColumns",
                "unit",
                "direction",
                "conditions",
                "missing",
                "footnotes",
                "rows",
            ],
        )?;
        let header = fields.strings("header", &[])?;
        let label_columns = fields.integer("labelColumns", Some(1), 1)?;
        if header.len() <= label_columns {
            return Err(fields.error("header", "must list the label columns and at least one model column"));
        }
        let mut rows = Vec::new();
        for (r, item) in fields.list("rows")?.iter().enumerate() {
            let row = Fields::of(
                item,
                format!("tables[{t}].rows[{r}]"),
                &["label", "skip", "unit", "direction", "domain", "conditions"],
            )?;
            let skip = row.skipped("label")?;
            let domain = row.optional_text("domain")?;
            if domain.as_deref().is_some_and(|d| !DOMAINS.contains(&d)) {
                return Err(row.error("domain", &format!("must be one of {}", DOMAINS.join(", "))));
            }
            rows.push(Row {
                label: row.text("label")?,
                skip,
                unit: row.optional_text("unit")?,
                direction: row.direction("direction")?,
                domain,
                conditions: row.joined_text("conditions")?,
            });
        }
        let table = TableSpec {
            id: fields.slug("id")?,
            index: fields.integer("index", None, 0)?,
            header,
            label_columns,
            unit: fields.optional_text("unit")?.unwrap_or_else(|| "score".into()),
            direction: fields.direction("direction")?.unwrap_or_else(|| "higher".into()),
            conditions: fields.joined_text("conditions")?,
            missing: fields.strings("missing", &DEFAULT_MISSING)?,
            footnotes: fields.strings("footnotes", &[])?,
            rows,
        };
        if table.footnotes.iter().any(String::is_empty) {
            return Err(fields.error("footnotes", "must not contain an empty marker"));
        }
        if !table_ids.insert(table.id.clone()) {
            return Err(fields.error("id", "is another table's id"));
        }
        tables.push(table);
    }

    let target = run.root.join(DATASETS).join(format!("{name}.json"));
    Ok(Release {
        spec,
        target,
        target_shown: format!("{DATASETS}/{name}.json"),
        source,
        models,
        skipped_columns,
        tables,
    })
}

/// The value a cell records: None when it is a missing marker; an error when it is outside
/// the grammar, or outside the row's unit.
fn cell_value(display: &str, table: &TableSpec, unit: &str) -> Result<Value, String> {
    let mut number = display;
    while let Some(marker) = table.footnotes.iter().find(|marker| number.ends_with(marker.as_str())) {
        number = &number[..number.len() - marker.len()];
    }
    if table.missing.iter().any(|marker| marker == number) {
        return Ok(Value::Null);
    }
    let parts = NUMBER.captures(number).ok_or_else(|| {
        "is not a value the importer reads: digits with optional decimals, minus sign and percent sign, \
         followed by the table's footnote markers, or one of its missing markers"
            .to_owned()
    })?;
    if !parts[2].is_empty() && unit != "%" {
        return Err(format!("has a percent sign, but its row's unit is {}", repr_str(unit)));
    }
    let value = py_float(&parts[1]).map_err(|error| error.msg)?;
    if unit == "%" && !(0.0..=100.0).contains(&value) {
        return Err("is outside 0 to 100, its row's unit being %".to_owned());
    }
    Ok(Value::Float(value))
}

fn numeric_count(observations: &[Value]) -> usize {
    observations.iter().filter(|o| !o.get("value").is_none_or(Value::is_null)).count()
}

/// The dataset a release builds.
fn build(release: &Release, run: &Run, helpers: &mut Importer) -> PyResult<Value> {
    let source = &release.source;
    let snapshot = run.root.join(&source.snapshot);
    let raw = read_bounded(&snapshot, MAX_SNAPSHOT)?;
    let meta_path = snapshot.with_extension("meta.json");
    let meta_shown = Path::new(&source.snapshot).with_extension("meta.json").display().to_string();
    let meta = load(&read_text(&meta_path)?, &meta_shown)?;
    let digest = sha256_hex(&raw);
    if digest != source.sha256 || meta.get_str("sha256") != Some(source.sha256.as_str()) {
        return Err(PyErr::value(format!(
            "{} is not the snapshot this spec was reviewed against: its SHA-256 is {digest}, its metadata records {}, \
             the spec {}. Review the tables against the new bytes before changing source.sha256.",
            source.snapshot,
            meta.get_str("sha256").map_or_else(|| "none".to_owned(), repr_str),
            repr_str(&source.sha256),
        )));
    }
    let url = meta.get_str("url").filter(|url| is_http_url(url)).ok_or_else(|| {
        PyErr::value(format!("{meta_shown}: url must be the http(s) address the snapshot was fetched from"))
    })?;
    let retrieved_at = meta
        .get_str("retrievedAt")
        .filter(|value| TIMESTAMP.captures(value).is_some_and(|parts| is_calendar_date(&parts[1])))
        .ok_or_else(|| {
            PyErr::value(format!(
                "{meta_shown}: retrievedAt must be the retrieval time with its time zone, such as 2026-09-12T09:21:41Z"
            ))
        })?;

    let mut parser = TableParser::default();
    html::HtmlParser::new().feed(&decode_utf8(raw)?, &mut parser)?;
    // A column maps to its model, or to None when the spec skips it.
    let by_column: HashMap<&str, Option<&Model>> = release
        .models
        .iter()
        .map(|m| (m.column.as_str(), Some(m)))
        .chain(release.skipped_columns.iter().map(|column| (column.as_str(), None)))
        .collect();
    let mut seen = HashSet::new();
    let mut models: IndexMap<String, Value> = IndexMap::new();
    let mut benchmarks: IndexMap<String, Value> = IndexMap::new();
    let mut observations = Vec::new();
    for (t, spec) in release.tables.iter().enumerate() {
        let at = format!("tables[{t}] ({})", spec.id);
        let table: &Table = parser.tables.get(spec.index).ok_or_else(|| {
            PyErr::value(format!(
                "{at}: the snapshot has {} tables; index {} is not one",
                parser.tables.len(),
                spec.index
            ))
        })?;
        let header = table.first().ok_or_else(|| PyErr::value(format!("{at}: the table has no rows")))?;
        if *header != spec.header {
            return Err(PyErr::value(format!(
                "{at}: the header row is {}, not the reviewed {}",
                text::repr_str_list(header),
                text::repr_str_list(&spec.header)
            )));
        }
        let columns = header[spec.label_columns..]
            .iter()
            .map(|column| {
                seen.insert(column.as_str());
                by_column.get(column.as_str()).copied().ok_or_else(|| {
                    PyErr::value(format!("{at}: column {} has no entry in the spec's models", repr_str(column)))
                })
            })
            .collect::<PyResult<Vec<Option<&Model>>>>()?;
        let mut expected = spec.rows.iter();
        for (r, cells) in table.iter().enumerate().skip(1) {
            if cells.len() != header.len() {
                return Err(PyErr::value(format!(
                    "{at}: row {r} has {} cells and the header {}",
                    cells.len(),
                    header.len()
                )));
            }
            // A row with no values (a section heading or spacer) records nothing.
            if cells[spec.label_columns..].iter().all(String::is_empty) {
                continue;
            }
            let row = expected
                .next()
                .ok_or_else(|| PyErr::value(format!("{at}: row {r}, {}, is not in the spec", repr_str(&cells[0]))))?;
            if cells[0] != row.label {
                return Err(PyErr::value(format!(
                    "{at}: row {r} is {}, not the reviewed {}",
                    repr_str(&cells[0]),
                    repr_str(&row.label)
                )));
            }
            if row.skip {
                continue;
            }
            let unit = row.unit.as_deref().unwrap_or(&spec.unit);
            // Further label columns, such as shot counts, qualify the row: they are part of
            // what it measures, so of its benchmark, and of every cell's conditions.
            let qualifiers: Vec<(&str, &str)> = (1..spec.label_columns)
                .map(|k| (header[k].as_str(), cells[k].as_str()))
                .filter(|(_, value)| !value.is_empty())
                .collect();
            let qualified: String = qualifiers.iter().map(|(_, value)| format!(" {value}")).collect();
            let bid = slug(&format!("{}{qualified} {} {}", row.label, spec.id, source.id));
            let name = format!(
                "{}{} \u{b7} {}",
                row.label,
                qualifiers.iter().map(|(_, value)| format!(" \u{b7} {value}")).collect::<String>(),
                spec.id
            );
            if benchmarks.contains_key(&bid) {
                return Err(PyErr::value(format!("{at}: row {r} repeats the benchmark {}", repr_str(&name))));
            }
            let catalog_ids = helpers.catalog_ids(&TRAILING_PARENTHETICAL.replace_all(&row.label, "${1}"))?;
            benchmarks.insert(
                bid.clone(),
                pydict! {
                    "id" => &bid,
                    "name" => name,
                    "unit" => unit,
                    "direction" => row.direction.as_deref().unwrap_or(&spec.direction),
                    "domain" => row.domain.as_deref().unwrap_or_else(|| domain(&row.label)),
                    "catalogIds" => catalog_ids,
                    "protocol" => format!("{} / {}", source.id, spec.id),
                },
            );
            let qualifiers: String = qualifiers.iter().map(|(column, value)| format!("{column}: {value}. ")).collect();
            for (offset, model) in columns.iter().copied().enumerate() {
                let Some(model) = model else { continue };
                let c = spec.label_columns + offset;
                let cell = &cells[c];
                let display = text::strip(cell);
                let value = cell_value(display, spec, unit).map_err(|problem| {
                    PyErr::value(format!(
                        "{at}: row {r} ({}), column {c} ({}): {} {problem}",
                        repr_str(&row.label),
                        repr_str(&model.column),
                        repr_str(display)
                    ))
                })?;
                models.entry(model.id.clone()).or_insert_with(|| {
                    pydict! {
                        "id" => &model.id,
                        "name" => &model.name,
                        "provider" => &model.provider,
                        "releasedAt" => model.released_at.as_deref(),
                    }
                });
                let conditions = format!(
                    "Source column: {}. {}{}{}{}",
                    model.column, model.conditions, spec.conditions, qualifiers, row.conditions
                );
                observations.push(pydict! {
                    "id" => slug(&format!("{} {bid} {}", source.id, model.id)),
                    "modelId" => &model.id,
                    "benchmarkId" => &bid,
                    "sourceId" => &source.id,
                    "date" => source.published_at.as_deref(),
                    "value" => value,
                    "displayValue" => display,
                    "conditions" => conditions.trim_end(),
                    "reportedModelLabel" => &model.column,
                    "reportedBenchmarkLabel" => &row.label,
                    "reportedCell" => cell,
                    "sourceTable" => &spec.id,
                    "sourceRow" => r,
                    "sourceColumn" => c,
                });
            }
        }
        if let Some(row) = expected.next() {
            return Err(PyErr::value(format!(
                "{at}: the spec's row {} is not in the table, or not in this order",
                repr_str(&row.label)
            )));
        }
    }
    let columns = release.models.iter().map(|m| &m.column).chain(&release.skipped_columns);
    if let Some(column) = columns.into_iter().find(|column| !seen.contains(column.as_str())) {
        return Err(PyErr::value(format!("models: column {} appears in no table", repr_str(column))));
    }
    if observations.is_empty() {
        return Err(PyErr::value("the spec imports no cells; every row or column is skipped"));
    }
    let ids: HashSet<&str> = observations.iter().filter_map(|o| o.get_str("id")).collect();
    if ids.len() != observations.len() {
        return Err(PyErr::value("two cells would share an observation id; give the models distinct ids"));
    }
    let mut record = pydict! {
        "id" => &source.id,
        "name" => &source.name,
        "url" => url,
        "publishedAt" => source.published_at.as_deref(),
        "retrievedAt" => retrieved_at,
        "kind" => &source.kind,
        "status" => "retrieved",
        "rawPath" => &source.snapshot,
        "sha256" => &source.sha256,
    };
    let fields = record.as_dict_mut().expect("pydict! builds a dict");
    if let Some(url) = &source.release_source_url {
        fields.insert("releaseSourceUrl".into(), Value::from(url));
    }
    fields.insert("notes".into(), Value::from(&source.notes));
    fields.insert("spec".into(), Value::from(&release.spec));
    fields.insert("observationCount".into(), Value::from(observations.len()));
    fields.insert("numericObservationCount".into(), Value::from(numeric_count(&observations)));
    // Records are keyed by their ids, so ordering by key orders by id.
    models.sort_unstable_keys();
    benchmarks.sort_unstable_keys();
    Ok(pydict! {
        "sources" => vec![record],
        "models" => models.into_values().collect::<Vec<_>>(),
        "benchmarks" => benchmarks.into_values().collect::<Vec<_>>(),
        "observations" => observations,
    })
}

/// The `spec` each source of a dataset records, if any.
fn recorded_specs(dataset: &Value) -> Vec<&str> {
    let sources = dataset.get("sources").and_then(Value::as_list).map_or(&[][..], Vec::as_slice);
    sources.iter().filter_map(|source| source.get_str("spec")).collect()
}

/// The records of one table of a dataset.
fn records<'a>(dataset: &'a Value, table: &str) -> &'a [Value] {
    dataset.get(table).and_then(Value::as_list).map_or(&[][..], Vec::as_slice)
}

/// A score dataset on disk.
struct Dataset {
    path: PathBuf,
    /// `path` under the root, for messages.
    shown: String,
    value: Value,
}

fn datasets(run: &Run) -> PyResult<Vec<Dataset>> {
    glob_suffix(&run.root.join(DATASETS), ".json")
        .into_iter()
        .map(|path| {
            let shown = relative(&path, &run.root).unwrap_or_else(|| path.display().to_string());
            let value = load(&read_text(&path)?, &shown)?;
            Ok(Dataset { path, shown, value })
        })
        .collect()
}

/// The dashboard merges every dataset, so each must agree with the others: no shared source
/// or benchmark, and one name, provider and release date per model id.
fn check_identity<'a>(
    release: &Release,
    payload: &Value,
    others: impl Iterator<Item = (&'a str, &'a Value)>,
) -> PyResult<()> {
    let models: HashMap<&str, &Value> =
        records(payload, "models").iter().filter_map(|m| Some((m.get_str("id")?, m))).collect();
    let benchmarks: HashSet<&str> = records(payload, "benchmarks").iter().filter_map(|b| b.get_str("id")).collect();
    for (shown, other) in others {
        if records(other, "sources").iter().any(|source| source.get_str("id") == Some(release.source.id.as_str())) {
            return Err(PyErr::value(format!(
                "source.id {} is already a source in {shown}",
                repr_str(&release.source.id)
            )));
        }
        if let Some(id) =
            records(other, "benchmarks").iter().filter_map(|b| b.get_str("id")).find(|id| benchmarks.contains(id))
        {
            return Err(PyErr::value(format!("benchmark {} is already in {shown}", repr_str(id))));
        }
        for theirs in records(other, "models") {
            let Some(ours) = theirs.get_str("id").and_then(|id| models.get(id)) else { continue };
            for key in ["name", "provider"] {
                if ours.get(key) != theirs.get(key) {
                    return Err(PyErr::value(format!(
                        "model {} has {key} {} here and {} in {shown}; one id is one model",
                        repr_str(ours.get_str("id").unwrap_or_default()),
                        json::dumps(ours.get(key).unwrap_or(&Value::Null)),
                        json::dumps(theirs.get(key).unwrap_or(&Value::Null)),
                    )));
                }
            }
            let released = ours.get_str("releasedAt").zip(theirs.get_str("releasedAt"));
            if let Some((a, b)) = released.filter(|(a, b)| a != b) {
                return Err(PyErr::value(format!(
                    "model {} is released {a} here and {b} in {shown}",
                    repr_str(ours.get_str("id").unwrap_or_default())
                )));
            }
        }
    }
    Ok(())
}

/// Build (or with `check`, verify) the dataset of every spec in data/releases, or of `spec`
/// alone; returns the summary the command prints. Every dataset is built and checked before
/// any is written, so a failing spec changes nothing.
pub fn execute(spec: Option<&Path>, check: bool, run: &Run) -> PyResult<Value> {
    let paths = match spec {
        Some(path) => vec![path.to_path_buf()],
        None => glob_suffix(&run.root.join(SPECS), ".json"),
    };
    let mut helpers: Option<Importer> = None;
    let mut releases = Vec::new();
    for path in &paths {
        let release = read_spec(path, run)?;
        // Catalog links come from the atlas, read once and only when there is a spec.
        if helpers.is_none() {
            helpers = Some(Importer::new()?);
        }
        let helpers = helpers.as_mut().expect("set above");
        let payload = build(&release, run, helpers).map_err(within(&release.spec))?;
        releases.push((release, payload));
    }

    let on_disk = datasets(run)?;
    let targets: HashSet<&Path> = releases.iter().map(|(release, _)| release.target.as_path()).collect();
    for (i, (release, payload)) in releases.iter().enumerate() {
        // The other specs' new datasets, and every dataset on disk that no spec here rebuilds.
        let others = releases
            .iter()
            .enumerate()
            .filter(|(j, _)| *j != i)
            .map(|(_, (other, payload))| (other.target_shown.as_str(), payload))
            .chain(
                on_disk
                    .iter()
                    .filter(|dataset| !targets.contains(dataset.path.as_path()))
                    .map(|dataset| (dataset.shown.as_str(), &dataset.value)),
            );
        check_identity(release, payload, others).map_err(within(&release.spec))?;
        let rebuilt = |dataset: &Dataset| recorded_specs(&dataset.value) == [release.spec.as_str()];
        if on_disk.iter().any(|dataset| dataset.path == release.target && !rebuilt(dataset)) {
            return Err(PyErr::value(format!(
                "{}: {} was not built from this spec; give the spec another file name",
                release.spec, release.target_shown
            )));
        }
    }
    if spec.is_none() {
        // A dataset whose spec is gone would otherwise stay, unchecked, in the dashboard.
        let built: HashSet<&str> = releases.iter().map(|(release, _)| release.spec.as_str()).collect();
        for dataset in &on_disk {
            if let Some(orphan) = recorded_specs(&dataset.value).into_iter().find(|recorded| !built.contains(recorded))
            {
                return Err(PyErr::value(format!(
                    "{} was built from {orphan}, which is gone; restore the spec or delete the dataset",
                    dataset.shown
                )));
            }
        }
    }

    let (mut observations, mut numeric) = (0, 0);
    let mut contents = Vec::new();
    for (release, payload) in &releases {
        let content = Dump::new().indent(2).ensure_ascii(false).dumps(payload) + "\n";
        if check {
            if !path_exists(&release.target)? {
                return Err(PyErr::value(format!(
                    "{}: {} does not exist; run `unibench import-release` to build it",
                    release.spec, release.target_shown
                )));
            }
            if read_bytes(&release.target)? != content.as_bytes() {
                return Err(PyErr::value(format!(
                    "{}: {} differs from what the spec builds; run `unibench import-release` and review the change",
                    release.spec, release.target_shown
                )));
            }
        }
        let rows = records(payload, "observations");
        observations += rows.len();
        numeric += numeric_count(rows);
        contents.push((&release.target, content));
    }
    if !check {
        for (target, content) in contents {
            write_atomic(target, content.as_bytes())?;
        }
    }
    Ok(pydict! {
        "mode" => if check { "checked" } else { "rebuilt" },
        "releases" => releases.len(),
        "observations" => observations,
        "numeric" => numeric,
    })
}

/// The tables of a retained HTML snapshot as [`build`] reads them: each row as a JSON list
/// of its cells, numbered as error messages and `sourceRow` number it, row 0 being the
/// header. Reads nothing else and writes nothing.
pub fn tables(snapshot: &Path) -> PyResult<String> {
    let mut parser = TableParser::default();
    html::HtmlParser::new().feed(&decode_utf8(read_bounded(snapshot, MAX_SNAPSHOT)?)?, &mut parser)?;
    let mut listing = String::new();
    for (index, table) in parser.tables.iter().enumerate() {
        listing += &format!("table {index}: {} rows\n", table.len());
        for (r, cells) in table.iter().enumerate() {
            listing += &format!("  {r}: {}\n", Dump::new().ensure_ascii(false).dumps(&Value::from(cells.clone())));
        }
    }
    Ok(listing)
}

pub fn main(argv: &[String]) -> ExitCode {
    main_with(argv, &Run::default())
}

/// [`main`] for a chosen [`Run`].
pub fn main_with(argv: &[String], run: &Run) -> ExitCode {
    let parsed = match SPEC.parse(argv) {
        Ok(parsed) => parsed,
        Err(code) => return code,
    };
    let spec = parsed.value("--spec").map(PathBuf::from);
    let result = match parsed.value("--tables") {
        Some(_) if spec.is_some() || parsed.flag("--check") => {
            Err(PyErr::value("--tables only lists a snapshot's tables; give it alone"))
        }
        Some(snapshot) => tables(Path::new(snapshot)).map(|listing| print!("{listing}")),
        None => execute(spec.as_deref(), parsed.flag("--check"), run)
            .map(|summary| println!("{}", Dump::new().dumps(&summary))),
    };
    super::finish(result, "", &[Exc::ValueError, Exc::OSError, Exc::KeyError])
}
