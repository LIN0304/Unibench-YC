//! `unibench audit-freshness`: reproduce the retained September 12 source-freshness audit
//! (`data/frontier/freshness-audit.json`) without networking.
//!
//! The audit distinguishes HTTP reachability, exact score-table equality, unchanged chart
//! bytes, release metadata and historical comparator identities. `--check` is read-only. A
//! later refresh must retain new bounded responses and review changes.

use super::import_frontier::{Importer, TableParser, chart_objects, chart_rows};
use super::import_openai::{self, clean};
use super::{glob_suffix, path_part, sha256_hex};
use crate::args::{Kind, Opt, Spec};
use crate::fsio::{join, path_exists, project_root, read_bounded, read_bytes, read_text, write_atomic};
use crate::py::html::{self, Handler};
use crate::py::json::{self, Dump, Value};
use crate::py::obj::{HashKey, contains, hash_key, item, iterate, py_lt, py_repr, str_receiver};
use crate::py::sort::sort_by_key;
use crate::py::{Exc, PyErr, PyResult, text};
use crate::pydict;
use indexmap::IndexMap;
use indexmap::map::Entry;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::ExitCode;

const SPEC: Spec = Spec {
    prog: "unibench audit-freshness",
    description: "Reproduce the retained September 12 source-freshness audit without networking. The audit distinguishes HTTP reachability, exact score-table equality, unchanged chart bytes, release metadata and historical comparator identities. --check is read-only. A later refresh must retain new bounded responses and review changes.",
    abbrev: false,
    options: &[Opt { flag: "--check", kind: Kind::Switch, help: None }],
};

const SNAPSHOT: &str = "data/frontier/raw/2026-09-12";
const REGISTRY_SNAPSHOT: &str = "data/frontier/raw/2026-09-12/registry-reviewed.json";
const OUT: &str = "data/frontier/freshness-audit.json";
const MAX_SNAPSHOT_BYTES: usize = 5 * 1024 * 1024;

const SCOPE: &str = "Every source report and model/configuration identity in the local score ledger was checked against retained official evidence on September 12, 2026. Table equality and asset hashes validate the ingested numerical evidence; they do not establish that all prose, all linked appendices, every provider release, or all model weights were audited.";

const LIMITATIONS: [&str; 5] = [
    "Model weights are not downloaded or served by this project; retained files are report evidence and metadata.",
    "Current registry coverage is a reviewed selection within represented providers, not an exhaustive worldwide model inventory.",
    "MiMo V2.5 Pro, Qwen3.8-Flash and Nemotron 3.5 Lightning have current official metadata but no imported score observations.",
    "GLM release days and MiMo V2.5 Pro / Qwen3.8-Flash release days remain unknown; conflicting Mistral dates are not resolved by guessing.",
    "Original report publication dates remain separate from independently verified model release dates and verification timestamps.",
];

const UNREGISTERED_NOTES: &str =
    "Historical reported checkpoint identity; current API availability is not inferred from old scores.";

/// Historical DeepSeek checkpoints whose API aliases now route elsewhere: identity, then
/// the lifecycle fields `item.update(...)` adds, in keyword order.
const FLASH_ALIASES: [&str; 3] = ["deepseek-v4-flash", "deepseek-v4-flash-0731", "deepseek-v4-flash-vision-exp"];
const FLASH_LIFECYCLE: [(&str, &str); 3] = [
    ("apiLifecycle", "retired-alias-routes-to-v4-1-flash"),
    ("lifecycleSourceUrl", "https://www.deepseek.com/en/news/deepseek-v4-1-flash/"),
    (
        "notes",
        "Historical benchmark scores retain their original checkpoint identities. Current legacy V4 Flash and Vision Exp API aliases route to V4.1 Flash; do not relabel these observations.",
    ),
];
const PRO_CHECKPOINTS: [&str; 2] = ["deepseek-v4-pro", "deepseek-v4-pro-0813"];
const PRO_LIFECYCLE: [(&str, &str); 4] = [
    ("apiLifecycle", "continued-service-in-current-pricing-docs"),
    ("lifecycleSourceUrl", "https://api-docs.deepseek.com/quick_start/pricing/"),
    ("earlierAnnouncementUrl", "https://www.deepseek.com/en/news/deepseek-v4-1-flash/"),
    (
        "notes",
        "The September 10 announcement scheduled a September 14 reroute, but the currently retrieved pricing documentation explicitly continues V4 Pro service after September 14 with unchanged billing until further notice. Preserve this official-document discrepancy and all historical checkpoint identities.",
    ),
];

/// `TableParser` with `<sup>` footnote markers removed: nothing inside a `sup` element
/// reaches the table parser. An unmatched `</sup>` makes the depth negative, which hides
/// the rest of the page, exactly as the Python counter did.
#[derive(Default)]
struct NoSupTables {
    tables: TableParser,
    skip: i64,
}

impl Handler for NoSupTables {
    fn handle_starttag(&mut self, tag: &str, attrs: &html::Attrs) -> PyResult<()> {
        if tag == "sup" {
            self.skip += 1;
        }
        if self.skip == 0 {
            self.tables.handle_starttag(tag, attrs)?;
        }
        Ok(())
    }

    fn handle_endtag(&mut self, tag: &str) -> PyResult<()> {
        if tag == "sup" {
            self.skip -= 1;
            return Ok(());
        }
        if self.skip == 0 {
            self.tables.handle_endtag(tag)?;
        }
        Ok(())
    }

    fn handle_data(&mut self, data: &str) -> PyResult<()> {
        if self.skip == 0 {
            self.tables.handle_data(data)?;
        }
        Ok(())
    }
}

/// The text a reader sees: every data chunk outside `script` and `style`.
#[derive(Default)]
struct VisibleText {
    ignore: i64,
    parts: Vec<String>,
}

impl Handler for VisibleText {
    fn handle_starttag(&mut self, tag: &str, _attrs: &html::Attrs) -> PyResult<()> {
        if tag == "script" || tag == "style" {
            self.ignore += 1;
        }
        Ok(())
    }

    fn handle_endtag(&mut self, tag: &str) -> PyResult<()> {
        if tag == "script" || tag == "style" {
            self.ignore -= 1;
        }
        Ok(())
    }

    fn handle_data(&mut self, data: &str) -> PyResult<()> {
        if self.ignore == 0 {
            self.parts.push(data.to_owned());
        }
        Ok(())
    }
}

/// A `dict` keyed by arbitrary hashable JSON values. The first key object stays; a later
/// assignment to an equal key (`1`, `1.0` and `True` are equal) replaces only the value.
#[derive(Default)]
struct KeyedDict(IndexMap<HashKey, (Value, Value)>);

impl KeyedDict {
    fn insert(&mut self, key: Value, value: Value) -> PyResult<()> {
        match self.0.entry(hash_key(&key)?) {
            Entry::Occupied(mut slot) => slot.get_mut().1 = value,
            Entry::Vacant(slot) => {
                slot.insert((key, value));
            }
        }
        Ok(())
    }

    fn get(&self, key: &Value) -> PyResult<Option<&Value>> {
        Ok(self.0.get(&hash_key(key)?).map(|(_, value)| value))
    }

    /// `d[key]`: a missing key raises `KeyError(key)`, whose `str()` is the key's `repr()`.
    fn subscript(&self, key: &Value) -> PyResult<&Value> {
        self.get(key)?.ok_or_else(|| PyErr::new(Exc::KeyError, py_repr(key)))
    }
}

/// `prefix + value`: only a `str` concatenates to a `str`.
fn concat(prefix: &str, value: &Value) -> PyResult<String> {
    match value {
        Value::Str(s) => Ok(format!("{prefix}{s}")),
        other => Err(PyErr::type_error(format!("can only concatenate str (not \"{}\") to str", other.type_name()))),
    }
}

/// The right operand of `path / value`: pathlib joins only strings.
/// `ROOT / part / ...` as pathlib builds it: an absolute part restarts the path, and the
/// result is normalized like `str(Path(...))` (empty and `.` segments and trailing slashes
/// dropped), so error messages name the same path Python's did.
fn rooted(parts: &[&str]) -> PathBuf {
    parts.iter().fold(project_root().to_path_buf(), |path, part| join(&path, std::ffi::OsStr::new(part)))
}

/// `value.get(key)`: dictionaries only.
fn dict_get<'a>(value: &'a Value, key: &str) -> PyResult<Option<&'a Value>> {
    match value {
        Value::Dict(d) => Ok(d.get(key)),
        other => Err(PyErr::new(Exc::AttributeError, format!("'{}' object has no attribute 'get'", other.type_name()))),
    }
}

/// `a > b`. Lists compare their first unequal items with `>` too, so a nested failure
/// names that pair, as CPython's message does.
fn py_gt(a: &Value, b: &Value) -> PyResult<bool> {
    if let (Value::List(x), Value::List(y)) = (a, b) {
        for (left, right) in x.iter().zip(y) {
            if !left.item_eq(right) {
                return py_gt(left, right);
            }
        }
        return Ok(x.len() > y.len());
    }
    py_lt(b, a).map_err(|_| {
        PyErr::type_error(format!("'>' not supported between instances of '{}' and '{}'", a.type_name(), b.type_name()))
    })
}

/// `max(values)`: the first of the largest values, compared with `>` as they arrive.
fn py_max(values: impl IntoIterator<Item = PyResult<Value>>) -> PyResult<Value> {
    let mut best: Option<Value> = None;
    for value in values {
        let value = value?;
        best = Some(match best {
            Some(current) if !py_gt(&value, &current)? => current,
            _ => value,
        });
    }
    best.ok_or_else(|| PyErr::value("max() iterable argument is empty"))
}

/// `sorted(values)` with Python's `<`.
fn py_sorted(values: Vec<Value>) -> PyResult<Vec<Value>> {
    sort_by_key(values, |v| Ok(v.clone()), py_lt)
}

fn substring_index(haystack: &str, needle: &str) -> PyResult<usize> {
    haystack.find(needle).ok_or_else(|| PyErr::value("substring not found"))
}

/// The evaluation grid of the Grok page text: from "Evals" up to the bold-score legend.
fn eval_grid(value: &str) -> PyResult<&str> {
    let start = substring_index(value, "Evals")?;
    let end = substring_index(value, "Best score per evaluation in bold.")?;
    Ok(if start < end { &value[start..end] } else { "" })
}

/// The single 35-row comparison chart embedded in the Kimi page.
fn kimi_chart(page: &str) -> PyResult<Value> {
    let mut objects = chart_objects(page)?;
    if objects.len() != 1 || chart_rows(&objects[0])? != 35 {
        return Err(PyErr::value("Kimi chart extraction shape changed"));
    }
    Ok(objects.swap_remove(0))
}

fn tables_of(page: &str) -> PyResult<Vec<Vec<Vec<String>>>> {
    let mut parser = TableParser::default();
    html::HtmlParser::new().feed(page, &mut parser)?;
    Ok(parser.tables)
}

/// Compare the current OpenAI page's comparison tables, footnote superscripts removed,
/// with the cells imported from the preserved text; returns the number of cells.
fn openai_cells(sid: &str, page: &str) -> PyResult<usize> {
    // `next(s for s in SPECS if ...)` without a match raises a bare StopIteration.
    let spec =
        import_openai::SOURCES.iter().find(|spec| spec.id == sid).ok_or_else(|| PyErr::new(Exc::StopIteration, ""))?;
    let old_rows = import_openai::parse_tables(&read_text(&rooted(&["data/scores/raw", spec.file]))?)?;
    let mut parser = NoSupTables::default();
    html::HtmlParser::new().feed(page, &mut parser)?;
    let mut current: HashMap<(String, String), String> = HashMap::new();
    for table in &parser.tables.tables {
        let header = table.first().ok_or_else(|| PyErr::new(Exc::IndexError, "list index out of range"))?;
        if header.len() < 2 || !clean(&header[1]).starts_with("GPT-") {
            continue;
        }
        for row in &table[1..] {
            for (column, cell) in header[1..].iter().zip(row.get(1..).unwrap_or_default()) {
                current.insert((clean(&row[0]), clean(column)), clean(cell));
            }
        }
    }
    let mut expected: HashMap<(String, String), String> = HashMap::new();
    for row in &old_rows {
        for (model, cell) in row.models.iter().zip(&row.cells) {
            expected.insert((row.label.clone(), model.clone()), cell.clone());
        }
    }
    if expected != current {
        return Err(PyErr::value(format!("OpenAI comparison cells changed: {sid}")));
    }
    Ok(expected.len())
}

/// Validate one score source against its September 12 snapshot. Returns the methods that
/// established its numerical evidence and the number of directly compared cells.
fn validate_source(sid: &Value, page: &str, assets: &Value) -> PyResult<(Vec<String>, i64)> {
    let mut methods: Vec<String> = Vec::new();
    let mut count = 0;
    let name = str_receiver(sid, "startswith")?;
    if name.starts_with("openai-") {
        count = openai_cells(name, page)? as i64;
        methods.push("every table cell and model header match after removing footnote superscripts".into());
    } else if name == "kimi-k3" {
        let old = read_text(&rooted(&["data/scores/raw/kimi-k3.html"]))?;
        if kimi_chart(&old)? != kimi_chart(page)? {
            return Err(PyErr::value("Kimi embedded comparison changed"));
        }
        count = 210;
        methods.push("all 35 embedded comparison rows, six columns and row comments are identical".into());
    } else if name == "grok-4-6" {
        let mut parser = VisibleText::default();
        html::HtmlParser::new().feed(page, &mut parser)?;
        let current = text::collapse_ws(&parser.parts.join(" "));
        let expected = text::collapse_ws(&read_text(&rooted(&["data/scores/raw/grok-4-6.text.txt"]))?);
        if eval_grid(&current)? != eval_grid(&expected)? {
            return Err(PyErr::value("Grok evaluation grid changed"));
        }
        count = 40;
        methods.push("complete visible evaluation grid, headers and original score strings match".into());
    } else if name == "deepseek-v4-1-flash-2026-09-10" {
        methods.push("new pinned official model card; deterministic importer validates 209 source cells and 210 split observations".into());
        count = 209;
    } else if name == "qwen3-8-max-0902" {
        if !tables_of(page)?.is_empty() {
            return Err(PyErr::value("Qwen product page now has tables; review score coverage"));
        }
        methods.push(
            "official product page still has no HTML comparison table; exact snapshot independently registered".into(),
        );
    } else {
        let old_path = rooted(&["data/scores/raw", &format!("{name}.html")]);
        if path_exists(&old_path)? {
            let old = tables_of(&read_text(&old_path)?)?;
            let new = tables_of(page)?;
            if old != new {
                return Err(PyErr::value(format!("HTML tables changed: {name}")));
            }
            if !old.is_empty() {
                methods.push(
                    "all original HTML tables, headers, displayed values and in-table footnotes are identical".into(),
                );
            }
        }
        let mut matching = 0;
        for asset in iterate(assets)?.iter() {
            let id = str_receiver(item(asset, "id")?, "startswith")?;
            if id.starts_with(name) || (name == "glm-5-3-flash-model-card" && id.starts_with("glm-5-3-flash-card")) {
                matching += 1;
            }
        }
        if matching > 0 {
            methods.push(format!("{matching} original chart/methodology assets re-fetched with identical SHA-256"));
        }
        if methods.is_empty() {
            return Err(PyErr::value(format!("No numerical evidence validation for {name}")));
        }
    }
    Ok((methods, count))
}

/// The items of `[x for b in bundles for x in b[key]]`.
fn flatten(bundles: &[Value], key: &str) -> PyResult<Vec<Value>> {
    let mut out = Vec::new();
    for bundle in bundles {
        out.extend(iterate(item(bundle, key)?)?.iter().cloned());
    }
    Ok(out)
}

fn build_payload() -> PyResult<Value> {
    let root = project_root();
    let registry = json::loads(&read_text(&root.join(REGISTRY_SNAPSHOT))?)?;
    let mut bundles = Vec::new();
    for path in glob_suffix(&root.join("data/scores"), ".json") {
        bundles.push(json::loads(&read_text(&path)?)?);
    }
    let score_sources = flatten(&bundles, "sources")?;
    let mut models = KeyedDict::default();
    for bundle in &bundles {
        for model in iterate(item(bundle, "models")?)?.iter() {
            models.insert(item(model, "id")?.clone(), model.clone())?;
        }
    }
    let observations = flatten(&bundles, "observations")?;

    let mut snapshots = KeyedDict::default();
    for path in glob_suffix(&root.join(SNAPSHOT), ".meta.json") {
        let meta = json::loads(&read_text(&path)?)?;
        if !contains(&meta, &Value::from("rawPath"))? {
            return Err(PyErr::value(concat("Unresolved fetch: ", item(&meta, "id")?)?));
        }
        let content = read_bounded(&rooted(&[path_part(item(&meta, "rawPath")?)?]), MAX_SNAPSHOT_BYTES)?;
        if Value::from(sha256_hex(&content)) != *item(&meta, "sha256")? {
            return Err(PyErr::value(concat("Snapshot hash mismatch: ", item(&meta, "id")?)?));
        }
        snapshots.insert(item(&meta, "id")?.clone(), meta)?;
    }
    let assets = json::loads(&read_text(&root.join(SNAPSHOT).join("asset-checks.json"))?)?;
    for asset in iterate(&assets)?.iter() {
        let old = rooted(&["data/scores/raw", path_part(item(asset, "id")?)?]);
        if Value::from(sha256_hex(&read_bytes(&old)?)) != *item(asset, "previousSha256")? {
            return Err(PyErr::value(concat("Previous visual asset changed: ", item(asset, "id")?)?));
        }
        if *item(asset, "status")? != Value::from("unchanged")
            || item(asset, "sha256")? != item(asset, "previousSha256")?
        {
            return Err(PyErr::value(concat("Changed visual asset needs review: ", item(asset, "id")?)?));
        }
    }

    let mut checks = Vec::new();
    for source in &score_sources {
        let sid = item(source, "id")?;
        let card = Value::from("deepseek-v4-1-flash-card");
        let snapshot_id = if *sid == Value::from("deepseek-v4-1-flash-2026-09-10") { &card } else { sid };
        let meta = snapshots.subscript(snapshot_id)?;
        let page = read_text(&rooted(&[path_part(item(meta, "rawPath")?)?]))?;
        let (methods, count) = validate_source(sid, &page, &assets)?;
        let name = str_receiver(sid, "startswith")?;
        checks.push(pydict! {
            "sourceId" => sid.clone(),
            "url" => item(source, "url")?.clone(),
            // `meta.get("httpStatus", meta.get("status"))`: the default is evaluated first.
            "httpStatus" => {
                let fallback = dict_get(meta, "status")?;
                dict_get(meta, "httpStatus")?.or(fallback).cloned().unwrap_or(Value::Null)
            },
            "verifiedAt" => item(meta, "retrievedAt")?.clone(),
            "retainedScoreSnapshotAt" => item(source, "retrievedAt")?.clone(),
            "currentSnapshotPath" => item(meta, "rawPath")?.clone(),
            "currentSha256" => item(meta, "sha256")?.clone(),
            "scoreEvidenceStatus" => if name.starts_with("deepseek-v4-1") { "newly-imported" } else { "verified-unchanged" },
            "methods" => Value::List(methods.into_iter().map(Value::from).collect()),
            "directCellComparisons" => count,
            "observationCount" => {
                let mut n = 0i64;
                for observation in &observations {
                    if item(observation, "sourceId")? == sid {
                        n += 1;
                    }
                }
                n
            },
        });
    }

    let mut release_by_score_model = KeyedDict::default();
    for entry in iterate(item(&registry, "models")?)?.iter() {
        for mid in iterate(item(entry, "scoreModelIds")?)?.iter() {
            release_by_score_model.insert(mid.clone(), entry.clone())?;
        }
    }
    let ordered = sort_by_key(models.0.into_values().collect(), |(mid, _)| Ok(mid.clone()), py_lt)?;
    let mut model_audit = Vec::new();
    for (mid, model) in &ordered {
        let entry = release_by_score_model.get(mid)?.filter(|entry| entry.truthy());
        let mut source_ids: IndexMap<HashKey, Value> = IndexMap::new();
        for observation in &observations {
            if item(observation, "modelId")? == mid {
                let source_id = item(observation, "sourceId")?;
                source_ids.entry(hash_key(source_id)?).or_insert_with(|| source_id.clone());
            }
        }
        let source_ids = py_sorted(source_ids.into_values().collect())?;
        if source_ids.is_empty() && entry.is_none() {
            return Err(PyErr::value(concat(
                "Model has neither source observations nor verified registry entry: ",
                mid,
            )?));
        }
        let mut audit = pydict! {
            "modelId" => mid.clone(),
            "name" => item(model, "name")?.clone(),
            "provider" => item(model, "provider")?.clone(),
            "role" => match entry {
                Some(_) => "current-registry",
                None if str_receiver(mid, "endswith")?.ends_with("-base") => "base-checkpoint",
                None => "historical-comparator",
            },
            "sourceIds" => Value::List(source_ids),
            "registryId" => match entry {
                Some(entry) => item(entry, "id")?.clone(),
                None => Value::Null,
            },
            "releaseMetadataVerified" => entry.is_some(),
            "notes" => match entry {
                None => Value::from(UNREGISTERED_NOTES),
                Some(entry) => item(entry, "notes")?.clone(),
            },
        };
        let lifecycle: &[(&str, &str)] = match mid.as_str() {
            Some(id) if FLASH_ALIASES.contains(&id) => &FLASH_LIFECYCLE,
            Some(id) if PRO_CHECKPOINTS.contains(&id) => &PRO_LIFECYCLE,
            _ => &[],
        };
        if let Value::Dict(fields) = &mut audit {
            for (key, value) in lifecycle {
                fields.insert((*key).to_owned(), Value::from(*value));
            }
        }
        model_audit.push(audit);
    }

    let verified_at = py_max(snapshots.0.values().map(|(_, meta)| item(meta, "retrievedAt").cloned()))?;
    let mut providers = std::collections::HashSet::new();
    for audit in &model_audit {
        providers.insert(hash_key(item(audit, "provider")?)?);
    }
    let registry_bytes = read_bytes(&root.join(REGISTRY_SNAPSHOT))?;
    let entries = item(&registry, "models")?.py_len().unwrap_or_default();
    Ok(pydict! {
        "schemaVersion" => 1,
        "verifiedAt" => verified_at,
        "scope" => SCOPE,
        "sourceCount" => checks.len(),
        "modelCount" => model_audit.len(),
        "providerCount" => providers.len(),
        "observationCount" => observations.len(),
        "sources" => Value::List(checks),
        "models" => Value::List(model_audit),
        "visualAssetChecks" => assets,
        "releaseRegistry" => pydict! {
            "path" => REGISTRY_SNAPSHOT,
            "sha256" => sha256_hex(&registry_bytes),
            "entries" => entries,
        },
        "limitations" => Value::List(LIMITATIONS.iter().map(|s| Value::from(*s)).collect()),
    })
}

fn run(check: bool) -> PyResult<()> {
    let payload = build_payload()?;
    let content = Dump::new().indent(2).ensure_ascii(false).dumps(&payload) + "\n";
    let out = project_root().join(OUT);
    if check {
        if !path_exists(&out)? || read_bytes(&out)? != content.as_bytes() {
            return Err(PyErr::value("Freshness audit differs from deterministic reconstruction"));
        }
    } else {
        write_atomic(&out, content.as_bytes())?;
    }
    let count = |key: &str| payload.get(key).cloned().unwrap_or(Value::Null);
    let assets = payload.get("visualAssetChecks").and_then(Value::py_len).unwrap_or_default();
    let summary = pydict! {
        "mode" => if check { "checked" } else { "rebuilt" },
        "sources" => count("sourceCount"),
        "models" => count("modelCount"),
        "observations" => count("observationCount"),
        "assets" => assets,
    };
    println!("{}", Dump::new().dumps(&summary));
    Ok(())
}

pub fn main(argv: &[String]) -> ExitCode {
    // The Python audit imported the frontier importer as a helper module, whose import-time
    // reads (atlas and report metadata) ran before argument parsing, outside any handler.
    if let Err(error) = Importer::new() {
        return super::finish(Err(error), "", &[]);
    }
    let parsed = match SPEC.parse(argv) {
        Ok(parsed) => parsed,
        Err(code) => return code,
    };
    super::finish(run(parsed.flag("--check")), "", &[Exc::ValueError, Exc::OSError, Exc::KeyError, Exc::AssertionError])
}
