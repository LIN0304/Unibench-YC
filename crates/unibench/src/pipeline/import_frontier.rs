//! `unibench import-frontier`: rebuild source-attributed observations from retained
//! official report evidence into `data/scores/frontier.json`.
//!
//! No network is required for rebuilding. HTML tables are parsed deterministically;
//! image tables have explicit, source-linked visual transcriptions below. Protocols
//! from different reports stay distinct. See docs/FRONTIER_SCORE_SOURCES.md.

use super::sha256_hex;
use crate::args::{Kind, Opt, Spec};
use crate::fsio::{decode_utf8, path_is_file, project_root, read_bounded, read_bytes, read_text, write_atomic};
use crate::py::dt::Date;
use crate::py::json::{self, Dump, JsonErrorKind, Value};
use crate::py::obj::{item, iterate, list_item, py_repr, py_str, str_item, str_receiver};
use crate::py::text::{self, RE_SPACE};
use crate::py::{Exc, PyErr, PyResult, html, re_digit_class};
use crate::pydict;
use indexmap::IndexMap;
use regex::Regex;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

const SPEC: Spec = Spec {
    prog: "unibench import-frontier",
    description: "Rebuild source-attributed observations from retained official report evidence. No network is required for rebuilding. HTML tables are parsed deterministically; image tables have explicit, source-linked visual transcriptions below. Protocols from different reports stay distinct. See docs/FRONTIER_SCORE_SOURCES.md.",
    abbrev: false,
    options: &[Opt {
        flag: "--check",
        kind: Kind::Switch,
        help: Some("Validate evidence and compare reconstruction with the artifact without writing"),
    }],
};

/// The original atlas reports: id, publication day, source notes. A `None` date means
/// publication day could not be established from stable evidence.
const REPORTS: [(&str, Option<&str>, &str); 14] = [
    (
        "claude-fable-5-1-mythos-5-1",
        None,
        "Official report main comparison table, including Mythos supplementary cell. Page states September 2026 but stable publication day not established. Production safeguards can route cyber tasks to Opus 4.8 and bio tasks to Opus 5; retain fallback conditions. Graph curves and linked system-card appendices are not fully imported.",
    ),
    (
        "muse-spark-1-3",
        Some("2026-09-02"),
        "Complete benchmark scorecard visually transcribed from retained official image. Publication date verified in page metadata and visible heading. OSWorld partial and binary are separate metrics. Methodology retained separately.",
    ),
    (
        "gemini-3-8-flash-flash-cyber",
        Some("2026-09-02"),
        "Complete primary benchmark image table transcribed, excluding pricing rows (commercial specs, not benchmark results). LVBench static and agentic are separate; comparison cells do not explicitly identify protocol and are kept as unspecified. Additional cyber charts retained; see extraction coverage. Publication date verified in metadata.",
    ),
    (
        "kimi-k3",
        None,
        "Complete 35-row, six-model benchmark table parsed from embedded Next.js JSON. Footnote says FrontierSWE dominance current as of July 16, 2026; that evaluation date does not independently establish publication day. Score units absent from most table rows remain score, not assumed percent. Fable 5 uses fallback. GLM nulls retained.",
    ),
    (
        "grok-4-6",
        Some("2026-08-12"),
        "Complete ten-row four-model Evals grid parsed from visible DOM text. Date August 12, 2026 verified in heading and metadata. Third-party columns are best of self-reported/public scores; not a common rerun. Grok columns high effort; GPT-5.6 Sol/Fable 5 max.",
    ),
    (
        "minimax-m3",
        Some("2026-06-01"),
        "Complete ten-panel primary benchmark chart visually transcribed. Chart asset revised June 19, later than displayed report publication June 1. Thus date is source publication, not measurement date. Metadata UTC date May 31 corresponds to displayed June 1. Additional narrative-only scores and technical appendices are not exhaustive.",
    ),
    (
        "inkling-small",
        Some("2026-07-30"),
        "All four HTML benchmark tables imported, excluding parameter-count specifications. Repeated identical table cells deduplicated; additional model columns retained. Page first published July 30; metadata modified August 31, so scores in this current snapshot are not asserted to have existed July 30. Tests ran effort0.99/temp1.0; coding trajectory cap256K; external self-reports retained.",
    ),
    (
        "qwen3-8-max-0902",
        None,
        "Official product page retrieved successfully. It describes snapshot alias qwen3.8-max-2026-09-02, pricing and capabilities but publishes no benchmark comparison table. No performance scores invented. Qwen3.8-Max columns elsewhere are not equated to this dated snapshot.",
    ),
    (
        "deepseek-v4-pro-0813",
        Some("2026-08-13"),
        "Complete official benchmark image table visually transcribed. HLE without/with tools split. DeepSeek public code-agent evaluations use DeepSeek Harness Minimal Mode, max effort, top_p0.95, temperature1.0. Date verified by official navigation/article breadcrumb.",
    ),
    (
        "deepseek-v4-flash-vision-exp",
        Some("2026-08-21"),
        "Complete official benchmark image table visually transcribed. Text-only DeepSeek Flash ignores multimodal input on two starred rows. Date verified by official navigation/article breadcrumb. Code-agent rows use DeepSeek Harness Minimal Mode, max tokens, top_p0.95, temperature1.0.",
    ),
    (
        "glm-5-3",
        None,
        "Complete official Hugging Face model-card comparison table imported. ExploitGym two-hour and six-hour budgets split. Stable source publication day unavailable; card update time is not model release date. Most numeric columns do not display units and remain score. Detailed source footnotes retained.",
    ),
    (
        "glm-5-3-flash",
        None,
        "Both original AutoClaw HTML tables imported. Page publication metadata and visible date appear generated at request time, so source publication date is unknown. Do not use the earlier unrelated GLM-5 paper date. Extra official model card retained separately; see supplemental coverage.",
    ),
    (
        "nvidia-nemotron-3-ultra",
        Some("2026-06-04"),
        "Complete seven-row four-model table imported. Parameter sizes preserved in conditions, model names normalized without treating size as a separate checkpoint. RULER unsupported-context cells remain null. Source publication June4 verified; modified June25.",
    ),
    (
        "mistral-medium-3-5-glm-5-2-search-toolkit-report",
        Some("2026-08-20"),
        "All four official SVG benchmark charts imported. FinanceBench150questions/368filings and OfficeQA Pro133questions/696TreasuryBulletins; three retrieval configurations kept separate. Accuracy percent verified in surrounding text. Efficiency ratios in prose are not converted into absolute benchmark scores.",
    ),
];

const ALIASES: [(&str, &str); 31] = [
    ("Fable 5.1", "Claude Fable 5.1"),
    ("Fable 5", "Claude Fable 5"),
    ("Opus 5", "Claude Opus 5"),
    ("Opus 4.8", "Claude Opus 4.8"),
    ("Opus-4.8", "Claude Opus 4.8"),
    ("Opus 4.7", "Claude Opus 4.7"),
    ("Mythos 5.1", "Claude Mythos 5.1"),
    ("Claude 4.5 Haiku", "Claude Haiku 4.5"),
    ("GPT 5.5", "GPT-5.5"),
    ("GPT 5.6 Sol", "GPT-5.6 Sol"),
    ("GPT 5.6 Luna", "GPT-5.6 Luna"),
    ("DeepSeek-V4 Pro-0813", "DeepSeek V4 Pro 0813"),
    ("DeepSeek-V4-Pro-0813", "DeepSeek V4 Pro 0813"),
    ("DeepSeek-V4-Flash-0731", "DeepSeek V4 Flash 0731"),
    ("DeepSeek-V4-Pro-Preview", "DeepSeek V4 Pro Preview"),
    ("DeepSeek-V4-Flash-Preview", "DeepSeek V4 Flash Preview"),
    ("DeepSeek-V4-Flash-Vision-Exp", "DeepSeek V4 Flash Vision Exp"),
    ("Kimi-K3", "Kimi K3"),
    ("GLM 5.1", "GLM-5.1"),
    ("GLM 5.2", "GLM-5.2"),
    ("Minimax M2.7", "MiniMax M2.7"),
    ("Nemotron-3 Nano-Omni", "NVIDIA Nemotron 3 Nano Omni"),
    ("Nemotron 3 Ultra", "NVIDIA Nemotron 3 Ultra"),
    ("Qwen3.5", "Qwen3.5 397B-A17B"),
    ("Mythos 5", "Claude Mythos 5"),
    ("Deepseek V4 Flash", "DeepSeek V4 Flash"),
    ("DeepSeek-V4-Vision-Exp", "DeepSeek V4 Flash Vision Exp"),
    ("Qwen 3.8 Max", "Qwen3.8-Max"),
    ("Qwen 3.8", "Qwen3.8"),
    ("Minimax M3", "MiniMax M3"),
    ("Nemotron 3 Ultra 550B A55B", "NVIDIA Nemotron 3 Ultra"),
];

const PROVIDERS: [(&str, &str); 15] = [
    ("GPT", "OpenAI"),
    ("Claude", "Anthropic"),
    ("Gemini", "Google"),
    ("Muse", "Meta"),
    ("Kimi", "Moonshot AI"),
    ("DeepSeek", "DeepSeek"),
    ("GLM", "Z.ai"),
    ("Qwen", "Alibaba"),
    ("NVIDIA", "NVIDIA"),
    ("Inkling", "Thinking Machines Lab"),
    ("Grok", "SpaceXAI"),
    ("MiniMax", "MiniMax"),
    ("MiMo", "Xiaomi"),
    ("Hy4", "Tencent"),
    ("Mistral", "Mistral AI"),
];

const DOMAIN_RULES: [(&str, &str); 10] = [
    ("mathematics", r"aime|hmmt|mathvision"),
    ("safety", r"cyber|exploit|fortress|strongreject|gray swan|cwe|staticbench|vulnerability"),
    (
        "professional",
        r"gdp|profbench|job.?bench|officeqa|office qa|spreadsheet|deck.bench|finance|harvey|banker|briefcase|apex.agent",
    ),
    ("retrieval", r"browsecomp|deepsearch|ruler|mrcr|omniscience|simpleqa"),
    ("science", r"gpqa|critpt|bio.?mystery|labbench"),
    ("coding", r"swe|program.?bench|scicode|kernel|vibe|svg.bench|nl2repo|posttrain|mls.?bench|code|cursor"),
    ("agents", r"terminal|toolathlon|mcp|automation|agents.? last|pinch|enterpriseops|tau |osworld|apex"),
    (
        "multimodal",
        r"mmmu|charxiv|chartography|babyvision|mvbench|mmvu|video|lvbench|zero|worldvqa|omnidoc|perception|audio|mmau|voice",
    ),
    ("language", r"ifbench|instruction|global.mmlu"),
    ("reasoning", r"hle|humanity|arc.agi|forecast|prophet|aa index|aa intelligence"),
];

static DOMAIN_PATTERNS: LazyLock<Vec<(&'static str, Regex)>> =
    LazyLock::new(|| DOMAIN_RULES.iter().map(|(d, r)| (*d, Regex::new(r).unwrap())).collect());
static NON_SLUG: LazyLock<Regex> = LazyLock::new(|| Regex::new("[^a-z0-9]+").unwrap());
static PARENTHESES: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"[{RE_SPACE}]*\([^)]*\)")).unwrap());
static DASH_CELL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!("^[\u{2014}\u{2013}](?:[{RE_SPACE}]|$)")).unwrap());
static UNSPLIT_START: LazyLock<Regex> = LazyLock::new(|| Regex::new("^[<>\u{2264}\u{2265}~]").unwrap());
static UNSPLIT_PAIR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!("[{d}][{RE_SPACE}]*/[{RE_SPACE}]*[{d}]", d = re_digit_class())).unwrap());
static NUMERIC: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"^(-?[{d}][{d},]*(?:\.[{d}]+)?)", d = re_digit_class())).unwrap());
static ANTHROPIC_SECTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new("^(?:Agentic scientific research |Agentic coding |Knowledge work |Computer use |Multidisciplinary reasoning |Business workflows )").unwrap()
});
static FOOTNOTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r" \[[{}]+\]", re_digit_class())).unwrap());
static NEXT_PUSH: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"self\.__next_f\.push\((\[.*?\])\)</script>").unwrap());
static OPTIONS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"\{"options":"#).unwrap());
static CALENDAR_DATE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"^(?:[{d}]{{4}}-[{d}]{{2}}-[{d}]{{2}})\z", d = re_digit_class())).unwrap());

fn raw_dir() -> PathBuf {
    project_root().join("data/scores/raw")
}

pub(super) fn slug(s: &str) -> String {
    let ascii: String = s.nfkd().filter(char::is_ascii).collect::<String>().to_ascii_lowercase();
    NON_SLUG.replace_all(&ascii, "-").trim_matches('-').to_owned()
}

fn normalize_model(raw: &str) -> String {
    let raw = raw.replace("\\n", " ").replace('\n', " ");
    let without_parentheses = PARENTHESES.replace_all(&raw, "");
    let name = text::strip(&without_parentheses);
    ALIASES.iter().find(|(alias, _)| *alias == name).map_or(name, |(_, canonical)| canonical).to_owned()
}

pub(super) fn provider(name: &str) -> &'static str {
    PROVIDERS.iter().find(|(prefix, _)| name.starts_with(prefix)).map_or("Unknown", |(_, p)| p)
}

pub(super) fn domain(name: &str) -> &'static str {
    let n = text::lower(name);
    if n.contains("terminal-bench-science") {
        return "science";
    }
    if n.contains("agentic if index") {
        return "language";
    }
    DOMAIN_PATTERNS.iter().find(|(_, pattern)| pattern.is_match(&n)).map_or("knowledge", |(d, _)| d)
}

/// Conservative family links; these links do not assert protocol equivalence.
fn catalog_norm(s: &str) -> String {
    text::lower(s)
        .replace("humanity's last exam", "hle")
        .chars()
        .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        .collect()
}

pub(super) use crate::py::num::py_float;

fn value_of(shown: &str) -> PyResult<Option<f64>> {
    let d = text::strip(shown);
    if d.is_empty()
        || matches!(d, "\u{2014}" | "\u{2013}" | "-" | "null" | "None" | "Not numerically labeled")
        || d.starts_with("N/A")
        || DASH_CELL.is_match(d)
    {
        return Ok(None);
    }
    // No ranges, inequalities or paired values may silently become point estimates.
    if UNSPLIT_START.is_match(d) || UNSPLIT_PAIR.is_match(d) {
        return Err(PyErr::value(format!("unsplit value {d}")));
    }
    let Some(caps) = NUMERIC.captures(d) else {
        return Err(PyErr::value(format!("unrecognized numeric cell {d}")));
    };
    py_float(&caps[1].replace(',', "")).map(Some)
}

fn index_error() -> PyErr {
    PyErr::new(Exc::IndexError, "list index out of range")
}

pub(super) fn at<T>(items: &[T], i: usize) -> PyResult<&T> {
    items.get(i).ok_or_else(index_error)
}

/// Python's `items[start:]`.
pub(super) fn from<T>(items: &[T], start: usize) -> &[T] {
    items.get(start..).unwrap_or_default()
}

fn values<S: AsRef<str>>(items: &[S]) -> Vec<Value> {
    items.iter().map(|s| Value::from(s.as_ref())).collect()
}

fn assertion(message: impl Into<String>) -> PyErr {
    PyErr::new(Exc::AssertionError, message)
}

/// `list.index(x)` for strings.
fn position(lines: &[&str], wanted: &str) -> PyResult<usize> {
    lines
        .iter()
        .position(|line| *line == wanted)
        .ok_or_else(|| PyErr::value(format!("{} is not in list", text::repr_str(wanted))))
}

pub(super) type Table = Vec<Vec<String>>;

/// `html.parser` handler collecting `<table>` rows of whitespace-collapsed cell text.
#[derive(Default)]
pub(super) struct TableParser {
    pub(super) tables: Vec<Table>,
    table: Option<Table>,
    row: Option<Vec<String>>,
    cell: Option<Vec<String>>,
}

fn none_append() -> PyErr {
    PyErr::new(Exc::AttributeError, "'NoneType' object has no attribute 'append'")
}

impl html::Handler for TableParser {
    fn handle_starttag(&mut self, tag: &str, _attrs: &html::Attrs) -> PyResult<()> {
        if tag == "table" {
            self.table = Some(Vec::new());
        } else if tag == "tr" && self.table.is_some() {
            self.row = Some(Vec::new());
        } else if (tag == "td" || tag == "th") && self.row.is_some() {
            self.cell = Some(Vec::new());
        }
        Ok(())
    }

    fn handle_data(&mut self, data: &str) -> PyResult<()> {
        if let Some(cell) = &mut self.cell {
            cell.push(data.to_owned());
        }
        Ok(())
    }

    fn handle_endtag(&mut self, tag: &str) -> PyResult<()> {
        if (tag == "td" || tag == "th") && self.cell.is_some() {
            let text_ = text::collapse_ws(&self.cell.as_ref().map(|c| c.join(" ")).unwrap_or_default());
            self.row.as_mut().ok_or_else(none_append)?.push(text_);
            self.cell = None;
        } else if tag == "tr" && self.row.is_some() {
            let row = self.row.take().unwrap_or_default();
            self.table.as_mut().ok_or_else(none_append)?.push(row);
        } else if tag == "table" && self.table.is_some() {
            self.tables.extend(self.table.take());
        }
        Ok(())
    }
}

/// The distinct chart objects in a Next.js page's flight data: each `{"options":` object
/// that decodes and carries `"data"`, in first-seen order. Undecodable pushes and objects
/// are skipped, as the Python `except json.JSONDecodeError: continue` did.
pub(super) fn chart_objects(page: &str) -> PyResult<Vec<Value>> {
    let mut objs: Vec<Value> = Vec::new();
    for caps in NEXT_PUSH.captures_iter(page) {
        let v = match json::loads(&caps[1]) {
            Ok(v) => v,
            Err(e) if e.kind == JsonErrorKind::Decode => continue,
            Err(e) => return Err(e.into()),
        };
        if v.py_len().is_none_or(|n| n < 2) {
            continue;
        }
        let Some(Value::Str(payload)) = v.as_list().and_then(|items| items.get(1)) else { continue };
        for m in OPTIONS.find_iter(payload) {
            let o = match json::raw_decode(payload, m.start()) {
                Ok((o, _)) => o,
                Err(e) if e.kind == JsonErrorKind::Decode => continue,
                Err(e) => return Err(e.into()),
            };
            if o.as_dict().is_some_and(|d| d.contains_key("data")) && !objs.contains(&o) {
                objs.push(o);
            }
        }
    }
    Ok(objs)
}

/// `len(obj["data"])` of a chart object.
pub(super) fn chart_rows(obj: &Value) -> PyResult<usize> {
    let data = item(obj, "data")?;
    data.py_len().ok_or_else(|| PyErr::type_error(format!("object of type '{}' has no len()", data.type_name())))
}

/// A bar chart of three retrieval settings: benchmark, the two models, and each setting's
/// pair of values.
type Chart = (&'static str, [&'static str; 2], [[&'static str; 2]; 3]);

/// One visually transcribed chart row: label, `|`-separated values, optional unit.
struct Visual(&'static str, &'static str, Option<&'static str>);

const fn v(label: &'static str, values: &'static str) -> Visual {
    Visual(label, values, None)
}

const fn vu(label: &'static str, values: &'static str, unit: &'static str) -> Visual {
    Visual(label, values, Some(unit))
}

/// One atlas benchmark as `catalog_ids` scans it: its normalized name and its id, or the
/// exception reading each raises.
type AtlasEntry = (PyResult<String>, PyResult<Value>);

pub(super) struct Importer {
    raw: PathBuf,
    atlas: Value,
    atlas_norms: Option<PyResult<Vec<AtlasEntry>>>,
    sources: IndexMap<String, Value>,
    models: IndexMap<String, Value>,
    benchmarks: IndexMap<String, Value>,
    observations: IndexMap<String, Value>,
}

impl Importer {
    /// The Python module's import-time state: the atlas and one source per report.
    pub(super) fn new() -> PyResult<Importer> {
        let raw = raw_dir();
        let atlas = json::loads(&read_text(&project_root().join("data/raw/atlas.json"))?)?;
        let mut sources = IndexMap::new();
        for (sid, date, notes) in REPORTS {
            let meta = json::loads(&read_text(&raw.join(format!("{sid}.meta.json")))?)?;
            let status = if sid == "qwen3-8-max-0902" { "retrieved-no-scores" } else { "retrieved" };
            sources.insert(
                sid.to_owned(),
                pydict! {
                    "id" => sid,
                    "name" => item(&meta, "name")?.clone(),
                    "url" => item(&meta, "url")?.clone(),
                    "publishedAt" => date,
                    "retrievedAt" => item(&meta, "retrievedAt")?.clone(),
                    "kind" => "official-model-report",
                    "notes" => notes,
                    "status" => status,
                    "rawPath" => format!("data/scores/raw/{sid}.html"),
                    "sha256" => item(&meta, "sha256")?.clone(),
                    "originalAtlasReport" => true,
                },
            );
        }
        Ok(Importer {
            raw,
            atlas,
            atlas_norms: None,
            sources,
            models: IndexMap::new(),
            benchmarks: IndexMap::new(),
            observations: IndexMap::new(),
        })
    }

    fn tables(&self, source: &str) -> PyResult<Vec<Table>> {
        let document = decode_utf8(read_bounded(&self.raw.join(format!("{source}.html")), 5 * 1024 * 1024)?)?;
        let mut parser = TableParser::default();
        html::HtmlParser::new().feed(&document, &mut parser)?;
        Ok(parser.tables)
    }

    /// Atlas benchmarks whose normalized name equals the label's. Each atlas entry is
    /// normalized once; a malformed entry raises where Python's scan would reach it.
    pub(super) fn catalog_ids(&mut self, label: &str) -> PyResult<Vec<Value>> {
        let n = catalog_norm(label);
        let atlas = &self.atlas;
        let entries = self.atlas_norms.get_or_insert_with(|| -> PyResult<Vec<AtlasEntry>> {
            let benchmarks = iterate(item(atlas, "benchmarks")?)?;
            Ok(benchmarks
                .iter()
                .map(|b| {
                    (
                        item(b, "name").and_then(|name| str_receiver(name, "lower")).map(catalog_norm),
                        item(b, "id").cloned(),
                    )
                })
                .collect())
        });
        let mut found = Vec::new();
        for (norm, id) in entries.as_ref().map_err(Clone::clone)? {
            if *norm.as_ref().map_err(Clone::clone)? == n {
                found.push(id.clone()?);
            }
        }
        Ok(found)
    }

    #[allow(clippy::too_many_arguments)]
    fn add(
        &mut self,
        sid: &str,
        label: &str,
        raw_model: &str,
        display: &Value,
        unit: &str,
        direction: &str,
        conditions: &str,
        variant: &str,
    ) -> PyResult<()> {
        let name = normalize_model(raw_model);
        let mid = slug(&name);
        if !self.models.contains_key(&mid) {
            let model = pydict! { "id" => mid.clone(), "name" => name.clone(), "provider" => provider(&name), "releasedAt" => Value::Null };
            self.models.insert(mid.clone(), model);
        }
        // Every report is a separate evaluation profile until compatibility is reviewed.
        let bid = slug(&format!("{label} {variant} {sid}"));
        if !self.benchmarks.contains_key(&bid) {
            let catalog = self.catalog_ids(label)?;
            let benchmark = pydict! {
                "id" => bid.clone(),
                "name" => if variant.is_empty() { label.to_owned() } else { format!("{label} \u{b7} {variant}") },
                "unit" => unit,
                "direction" => direction,
                "domain" => domain(label),
                "catalogIds" => catalog,
                "protocol" => if variant.is_empty() { sid.to_owned() } else { format!("{sid} / {variant}") },
            };
            self.benchmarks.insert(bid.clone(), benchmark);
        }
        let existing = &self.benchmarks[&bid];
        if existing.get_str("unit") != Some(unit) || existing.get_str("direction") != Some(direction) {
            return Err(assertion(""));
        }
        let oid = slug(&format!("{sid} {bid} {mid}"));
        let date = self.sources.get(sid).ok_or_else(|| PyErr::key(sid))?;
        let date = item(date, "publishedAt")?.clone();
        let shown = py_str(display);
        let value = value_of(&shown)?;
        let observation = pydict! {
            "id" => oid.clone(),
            "modelId" => mid,
            "benchmarkId" => bid,
            "sourceId" => sid,
            "date" => date,
            "value" => value,
            "displayValue" => shown,
            "conditions" => text::strip(&format!("Source column: {raw_model}. {conditions}")).to_owned(),
        };
        if let Some(old) = self.observations.get(&oid) {
            if old.get("value") != observation.get("value") {
                return Err(assertion(format!(
                    "({}, {}, {})",
                    text::repr_str(&oid),
                    py_repr(old),
                    py_repr(&observation)
                )));
            }
            return Ok(());
        }
        self.observations.insert(oid, observation);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn row<M: AsRef<str>>(
        &mut self,
        sid: &str,
        label: &str,
        ms: &[M],
        vals: &[Value],
        unit: &str,
        direction: &str,
        conditions: &str,
        variant: &str,
    ) -> PyResult<()> {
        if ms.len() != vals.len() {
            return Err(assertion(format!(
                "({}, {}, {}, {})",
                text::repr_str(sid),
                text::repr_str(label),
                ms.len(),
                vals.len()
            )));
        }
        for (m, v) in ms.iter().zip(vals) {
            self.add(sid, label, m.as_ref(), v, unit, direction, conditions, variant)?;
        }
        Ok(())
    }

    fn visual(
        &mut self,
        sid: &str,
        ms: &[&str],
        rows: &[Visual],
        conditions: &str,
        default_unit: &str,
    ) -> PyResult<()> {
        let conditions = format!("Visually transcribed from retained official chart. {conditions}");
        for Visual(label, joined, unit) in rows {
            let vals = values(&joined.split('|').collect::<Vec<_>>());
            self.row(sid, label, ms, &vals, unit.unwrap_or(default_unit), "higher", &conditions, "")?;
        }
        Ok(())
    }

    fn validate_evidence(&self) -> PyResult<()> {
        let pins = json::loads(&read_text(&self.raw.join("visual-transcription-hashes.json"))?)?;
        let pins = pins.as_dict().ok_or_else(|| {
            PyErr::new(Exc::AttributeError, format!("'{}' object has no attribute 'items'", pins.type_name()))
        })?;
        for (filename, expected) in pins {
            let actual = sha256_hex(&read_bytes(&self.raw.join(filename))?);
            if Value::from(actual) != *expected {
                return Err(assertion(format!("Chart changed; transcription needs review: {filename}")));
            }
        }
        for (sid, _, _) in REPORTS {
            let meta = json::loads(&read_text(&self.raw.join(format!("{sid}.meta.json")))?)?;
            let actual = sha256_hex(&read_bytes(&self.raw.join(format!("{sid}.html")))?);
            if Value::from(actual) != *item(&meta, "sha256")? {
                return Err(assertion(format!("{sid} HTML hash mismatch")));
            }
        }
        Ok(())
    }

    fn import_inkling(&mut self) -> PyResult<()> {
        let sid = "inkling-small";
        let common = "Effort0.99; temperature1.0; coding trajectory limit256K. External models may use provider/self-reported best harness; source footnotes apply. Current page updated August31; these values are not asserted to be launch-day measurements.";
        for t in self.tables(sid)? {
            let header = if at(at(&t, 0)?, 1)? == "Open weights" { 1 } else { 0 };
            let ms = from(at(&t, header)?, 1).to_vec();
            for r in from(&t, header + 1) {
                if r.len() != ms.len() + 1 || r[1..].iter().all(String::is_empty) || r[0].starts_with("Params") {
                    continue;
                }
                let label = r[0].replace(" *", "").replace(" \u{2020}", "").replace("(Standard 10)", "Standard 10");
                if label.contains("Charxiv RQ") || label.contains("MCP Atlas public / all") {
                    let labels = if label.contains("Charxiv") {
                        ["CharXiv RQ original", "CharXiv RQ with Python"]
                    } else {
                        ["MCP Atlas public", "MCP Atlas all"]
                    };
                    for (j, split_label) in labels.iter().enumerate() {
                        let vals: Vec<Value> =
                            r[1..].iter().map(|v| Value::from(v.split('/').nth(j).unwrap_or("\u{2014}"))).collect();
                        self.row(sid, split_label, &ms, &vals, "%", "higher", common, "")?;
                    }
                } else {
                    let cells = &r[1..];
                    let unit = if cells.iter().any(|v| v.contains('%')) {
                        "%"
                    } else if label == "GDPval-AA v2" || label == "AA-Briefcase" {
                        "Elo"
                    } else if label.contains("Brier Score") {
                        "Brier score"
                    } else if label.contains("Brier Index") {
                        "Brier index"
                    } else {
                        "score"
                    };
                    let direction = if label.contains("Brier Score") { "lower" } else { "higher" };
                    self.row(sid, &label, &ms, &values(cells), unit, direction, common, "")?;
                }
            }
        }
        Ok(())
    }

    fn import_glm(&mut self) -> PyResult<()> {
        let sid = "glm-5-3";
        let tables = self.tables(sid)?;
        let t = at(&tables, 0)?;
        let ms = from(at(t, 0)?, 1);
        const NOTES: [(&str, &str); 13] = [
            ("Terminal Bench2.1", "Claude Code2.1.207; temp1/top_p1; maxout65536; timeout6h."),
            (
                "Terminal Bench3.0",
                "Claude Code2.1.207; max effort;400K context/128K output;avg@3;600turns/10h; ToolSearch disabled; official verifier.",
            ),
            ("DeepSWE", "v1.1; mini-swe-agent; temp0.95/top_p1;6h/400K context."),
            ("NL2Repo", "temp1/top_p1;64K output/1M context;rule and LLM checks."),
            ("Toolathlon", "official evaluation pass@1 averaged over3runs."),
            ("Automation", "v1.0.6 with null-type fix PR13."),
            ("ALE", "ALE-CLI;105tasks; Claude Code1M context64K output; task-specific4h/up to8h."),
            ("HLE", "tools;temp1/top_p0.95;maxout163840/context300000 with management;GPT-5.6 Luna medium judge."),
            (
                "CyberGym",
                "1507tasks; Claude Code2.1.207;max effort,temp1/top_p1/maxout128K; single-run pass@1; gitremoved;network whitelist.",
            ),
            ("ExploitBench", "41tasks;coverage averaged over3revisions, union per task;max300rounds;128K output."),
            ("FrontierSWE", "Proximal;1M context128K output;dominance as of2026-08-14."),
            (
                "PostTrain",
                "Claude Code;1M context128K output;weighted average3runs;fallback zero-shot base when no evaluation score.",
            ),
            ("Marathon", "v1.1;Claude Code;1M context128K output;temp1/top_p0.95;anti-cheat/build fixes."),
        ];
        let squash = |s: &str| text::lower(&s.replace(' ', ""));
        for r in from(t, 1) {
            let label = at(r, 0)?;
            let note = NOTES.iter().find(|(key, _)| squash(label).contains(&squash(key))).map_or(
                "Source model-card task footnotes apply; comparison columns may use differing harnesses.",
                |(_, note)| note,
            );
            let cond = format!("GLM models maximum reasoning effort. {note}");
            if label.contains("ExploitGym") {
                for (j, budget) in ["2h", "6h"].iter().enumerate() {
                    let vals = from(r, 1)
                        .iter()
                        .map(|v| {
                            if v.contains('/') {
                                v.split('/').nth(j).map(|p| Value::from(text::strip(p))).ok_or_else(index_error)
                            } else {
                                Ok(Value::from(v.as_str()))
                            }
                        })
                        .collect::<PyResult<Vec<_>>>()?;
                    self.row(sid, &format!("ExploitGym {budget}"), ms, &vals, "tasks solved", "higher", "869tasks; single run; Claude Code2.1.207;max effort/no web;temp1/top_p1/128K output;normalized API inference rate GLM115TPS,Kimi40TPS,Qwen47TPS plus non-API time;network whitelist.", "")?;
                }
            } else {
                let unit = if label.contains("GDPval") { "Elo" } else { "score" };
                self.row(sid, label, ms, &values(from(r, 1)), unit, "higher", &cond, "")?;
            }
        }
        let sid = "glm-5-3-flash";
        for t in self.tables(sid)? {
            for r in from(&t, 1) {
                let label = at(r, 0)?;
                let unit = if label.contains("GDPval") { "Elo" } else { "score" };
                self.row(sid, label, from(at(&t, 0)?, 1), &values(from(r, 1)), unit, "higher", "Official AutoClaw table. Exact harness, effort and unit not specified here; do not assume equivalence to GLM-5.3 model-card evaluations.", "")?;
            }
        }
        Ok(())
    }

    fn import_anthropic(&mut self) -> PyResult<()> {
        let sid = "claude-fable-5-1-mythos-5-1";
        let tables = self.tables(sid)?;
        let t = at(&tables, 0)?;
        let ms = from(at(t, 0)?, 1);
        let common = "Production safeguards: cyber interventions may fall back to Opus4.8, bio to Opus5. No interventions in Fable5.1/Fable5 OSWorld or Fable5 AutomationBench; other cells preserve fallback caveat. Source table is current snapshot, publication day unknown.";
        for r in from(t, 1) {
            if r.len() == 4 && r[0].contains("with tools") {
                self.row(sid, "Humanity's Last Exam with tools", ms, &values(r), "%", "higher", common, "")?;
                continue;
            }
            if r.len() != 5 {
                continue;
            }
            let label = ANTHROPIC_SECTION.replace(&r[0], "");
            let mut label = FOOTNOTE.replace_all(&label, "").into_owned();
            let mut vals = values(&r[1..]);
            if label.contains("OSWorld") {
                label.push_str(if r[1].contains("partial") { " partial" } else { " strict" });
            }
            if label.contains("Humanity's Last Exam") {
                label.push_str(" no tools");
            }
            if label.contains("Terminal-Bench 4.0") {
                self.add(
                    sid,
                    &label,
                    "Mythos 5.1",
                    &Value::from("60.9%"),
                    "%",
                    "higher",
                    &format!("{common}Supplementary value in Fable5.1 table cell."),
                    "",
                )?;
                vals[0] = Value::from("55.8%");
            }
            let unit = if label.contains("GDPval") { "Elo" } else { "%" };
            self.row(sid, &label, ms, &vals, unit, "higher", common, "")?;
        }
        Ok(())
    }

    fn import_kimi(&mut self) -> PyResult<()> {
        let sid = "kimi-k3";
        let page = read_text(&self.raw.join(format!("{sid}.html")))?;
        let objs = chart_objects(&page)?;
        if objs.len() != 1 || chart_rows(&objs[0])? != 35 {
            return Err(assertion(""));
        }
        for r in list_item(&objs[0], "data")? {
            let name = str_item(r, "benchmark")?;
            let comment = match r.get("comment") {
                None => "",
                Some(Value::Str(c)) => c.as_str(),
                Some(other) => {
                    return Err(PyErr::type_error(format!(
                        "can only concatenate str (not \"{}\") to str",
                        other.type_name()
                    )));
                }
            };
            let mut cond = format!("Kimi K3 max effort/temp1/top_p1. {comment}. ");
            cond.push_str(if name.contains("DeepSWE") {
                "v1.1; Kimi Code; competitor harnesses source/leaderboard-specific."
            } else if name.contains("Terminal") {
                "K3 Kimi Code; GLM Claude Code; Opus/Fable Terminus2; GPT Codex; best across harnesses."
            } else if name.contains("Marathon") {
                "v1.1 H20-calibrated GPU tasks; K3/Claude Claude Code, GPT Codex; Fable fallback35%."
            } else if name.contains("PostTrain") {
                "avg3; H20 rather than original H100; Claude Code/Codex by model."
            } else if name.contains("Office QA") {
                "PDF corpus rendered as images rather than machine-readable text; competitor star denotes source condition footnote."
            } else if name.contains("MCP") {
                "500-task public subset;100turns;Gemini3.1Pro judge."
            } else if name.contains("Automation") {
                "600-task public subset."
            } else if name.contains("BrowseComp") {
                "300K context with compaction."
            } else if *item(r, "type")? == Value::from("Vision") {
                "avg3 except ZeroBench pass@5; official setup; MMMU-Pro original image-first input order."
            } else {
                "Per-benchmark source footnotes apply; same row does not imply identical harness. Asterisk retained from table."
            });
            let unit = if name.contains("Elo-score") {
                "Elo"
            } else if name.contains("f1-score") {
                "F1 score"
            } else {
                "score"
            };
            let scores = list_item(r, "scores")?;
            let models = scores.iter().map(|x| item(x, "model").cloned()).collect::<PyResult<Vec<_>>>()?;
            let vals = scores.iter().map(|x| item(x, "value").cloned()).collect::<PyResult<Vec<_>>>()?;
            for (model, value) in models.iter().zip(&vals) {
                let Some(model) = model.as_str() else {
                    return Err(PyErr::new(
                        Exc::AttributeError,
                        format!("'{}' object has no attribute 'replace'", model.type_name()),
                    ));
                };
                self.add(sid, name, model, value, unit, "higher", &cond, "")?;
            }
        }
        Ok(())
    }

    fn import_grok(&mut self) -> PyResult<()> {
        let sid = "grok-4-6";
        let plain = read_text(&self.raw.join(format!("{sid}.text.txt")))?;
        let all = text::splitlines(&plain);
        let start = position(&all, "Evals")?;
        let end = position(
            &all,
            "Best score per evaluation in bold. Third-party model scores are the best of self-reported or publicly available results.",
        )?;
        let lines = &all[start..end.max(start)];
        let rows = &lines[position(lines, "AA Intelligence Index")?..];
        if rows.len() != 50 {
            return Err(assertion(""));
        }
        let ms = ["Grok 4.6 (High)", "Grok 4.5 (High)", "GPT-5.6 Sol (Max)", "Fable 5 (Max)"];
        for r in rows.chunks(5) {
            let unit = if r[1..].iter().any(|v| v.contains('%')) {
                "%"
            } else if r[0] == "GDPVal-AA v2" || r[0] == "AA-Briefcase" {
                "Elo"
            } else {
                "score"
            };
            self.row(sid, r[0], &ms, &values(&r[1..]), unit, "higher", "Competitor figures best of provider system cards or public leaderboards; not an identical-harness rerun. Effort as source column.", "")?;
        }
        Ok(())
    }

    fn import_nvidia(&mut self) -> PyResult<()> {
        let sid = "nvidia-nemotron-3-ultra";
        let tables = self.tables(sid)?;
        let t = at(&tables, 0)?;
        let labels = [
            "PinchBench",
            "EnterpriseOps-Gym",
            "Terminal-Bench 2.0",
            "IFBench",
            "GDPval-AA",
            "ProfBench Search",
            "RULER 1M",
        ];
        for (label, r) in labels.iter().zip(from(t, 1)) {
            let unit = if *label == "GDPval-AA" { "Elo" } else { "%" };
            self.row(sid, label, from(at(t, 0)?, 1), &values(from(r, 1)), unit, "higher", "NVIDIA report table. Model parameter counts preserved in source-column label. Unsupported256K-context RULER cells remain null; no context extrapolation.", "")?;
        }
        Ok(())
    }

    fn import_visuals(&mut self) -> PyResult<()> {
        let sid = "deepseek-v4-pro-0813";
        let ms = [
            "DeepSeek-V4-Pro-0813",
            "DeepSeek-V4-Flash-0731",
            "DeepSeek-V4-Pro-Preview",
            "DeepSeek-V4-Flash-Preview",
            "GLM-5.2",
            "Kimi-K3",
            "Opus-4.8",
            "Fable 5 (w/ fallback)",
        ];
        self.visual(
            sid,
            &ms,
            &[
                v("HLE without tools", "42.7|37.8|37.7|34.8|40.5|43.5|49.8|53.3"),
                v("HLE with tools", "60.0|51.5|48.2|45.1|54.7|56.0|57.9|63.0"),
                v("Terminal Bench 2.1", "87.9|82.7|72.1|61.8|81.0|88.3|85.0|88.0"),
                v("NL2Repo", "61.5|54.2|38.5|39.4|48.9|-|69.7|-"),
                v("CyberGym", "83.3|76.7|52.7|38.7|-|80.0|78.3|83.1"),
                v("DeepSWE", "62.7|54.4|12.8|7.3|46.2|67.5|58.0|70.0"),
                v("Toolathlon-Verified", "74.1|70.3|55.9|49.7|59.9|76.5|76.2|77.9"),
                v("Agents' Last Exam", "25.7|25.2|16.5|15.8|23.8|27.6|25.7|-"),
                v("AutomationBench Public", "31.8|25.1|12.8|10.8|12.9|30.8|27.2|29.1"),
                v("DSBench-FullStack", "71.1|68.7|41.8|37.0|61.8|73.7|71.6|77.2"),
                v("DSBench-Hard", "67.2|59.6|31.1|25.8|54.5|63.0|71.7|68.3"),
            ],
            "DeepSeek public code-agent rows: DeepSeek Harness Minimal Mode, max effort/top_p0.95/temp1.0; other harnesses may differ. Numeric chart does not state percent unit.",
            "score",
        )?;
        let sid = "deepseek-v4-flash-vision-exp";
        let ms = ["DeepSeek-V4-Flash-Vision-Exp", "DeepSeek-V4-Flash-0731", "Opus-4.8"];
        self.visual(
            sid,
            &ms,
            &[
                v("Terminal Bench 2.1", "83.9|82.7|85.0"),
                v("NL2Repo", "57.7|54.2|69.7"),
                v("CyberGym", "75.3|76.7|78.3"),
                v("DeepSWE", "59.3|54.4|58.0"),
                v("Toolathlon-Verified", "75.9|70.3|76.2"),
                v("DSBench-Hard", "63.6|59.6|71.7"),
                v("AutomationBench Public", "25.7|25.1|27.2"),
                v("ApexBench Pass@1", "36.5|26.2**|39.4"),
                v("Agents' Last Exam", "27.3|25.2**|25.7"),
                v("Chartography", "64.3|-|65.0"),
                v("ZeroBench Pass@5", "35.0|-|34.0"),
            ],
            "Text code-agent rows use DeepSeek Harness Minimal Mode/max tokens/top_p0.95/temp1.0. **DeepSeek text-only Flash ignores multimodal elements on ApexBench and Agents Last Exam.",
            "score",
        )?;
        let sid = "muse-spark-1-3";
        let ms = ["Muse Spark 1.3 (max)", "Muse Spark 1.2 (xhigh)", "GPT 5.6 Sol (max)", "Opus 5 (max)"];
        self.visual(
            sid,
            &ms,
            &[
                vu("GDPval-AA v2", "1754|1615|1710|1824", "Elo"),
                v("JobBench", "64.9|61.6|45.4|65.7"),
                vu("DeepSearchQA", "90.3|85.9|93.1|90.4", "F1 score"),
                v("Agentic IF Index Internal", "57.8|46.2|60.5|59.1"),
                vu("AutomationBench public v3", "49.6|38.2|46.7|50.3", "%"),
                v("MRCR v2 8-needle 256K-512K", "98.5|66.3|91.5|-"),
                v("MRCR v2 8-needle 512K-1M", "98.1|55.5|73.8|-"),
                vu("DeepSWE v1.1", "75.4|55.0|73.0|74.0", "%"),
                vu("SWEAtlas CodeBase QnA", "59.4|46.2|53.5|52.7", "%"),
                vu("Terminal-Bench 2.1", "88.8|82.9|88.8|86.7", "%"),
            ],
            "Effort in model column. Meta selects highest comparable primary metric across own runs, official leaderboard or provider self-reports. Refusals stay in denominator. JobBench mean rubric score; DeepSearchQA F1/common browser; Automation public v3/pass@1; DeepSWE mini-swe-agent for Muse1.3/Datacurve others; Terminal native harnesses; MRCR v2 100examples per token band,8needles,o200k_base token count,mean sequence-matcher ratio. Retained Meta PDF supplies exact metric definitions.",
            "score",
        )?;
        for (label, vals, unit) in [
            ("OSWorld 2.0 partial", ["66.9", "47.6", "62.7", "68.3"], "score"),
            ("OSWorld 2.0 binary", ["32.0", "17.9", "27.3", "31.4"], "%"),
        ] {
            for (m, value) in ms.iter().zip(vals) {
                let release = if m.contains("1.2") { "06.24" } else { "08.08" };
                self.add(
                    sid,
                    label,
                    m,
                    &Value::from(value),
                    unit,
                    "higher",
                    &format!("108workflows; common internal framework, official task environments and programmatic grading. Mean partial score or strict binary completion as named. Meta PDF specifies benchmark release {release}."),
                    &format!("release {release}"),
                )?;
            }
        }
        let sid = "minimax-m3";
        let ms = ["MiniMax M3", "Opus 4.7", "GPT 5.5", "Gemini 3.1 Pro"];
        self.visual(
            sid,
            &ms,
            &[
                v("SWE Bench Pro", "59.0|64.3|58.6|54.2"),
                v("Terminal Bench 2.1", "66.0|66.1|78.2|70.0"),
                v("VIBE V2", "50.1|55.8|50.5|28"),
                v("SVG-Bench", "63.7|62.3|58.2|59.2"),
                v("KernelBench Hard", "28.8|30.7|20.9|18.6"),
                v("BrowseComp", "83.5|79.3|84.4|85.9"),
                v("GDPval rubrics", "74.7|79.8|80.6|57.8"),
                v("BankerToolBench", "76.1|81.3|70.0|67.0"),
                v("MCP Atlas", "74.2|77|75.3|69.2"),
                v("OSWorld-verified", "75.2|82.8|78.7|76.2"),
            ],
            "Primary chart asset dated June19 though article published June1. VIBEV2/SVGBench internal Claude Code avg3; KernelBenchHard Blackwell sm120 normalized peak-compute efficiency averaged9questions. Source footnotes define task-specific harnesses; do not read all0\u{2013}100 values as accuracy percentages.",
            "score",
        )?;
        let sid = "gemini-3-8-flash-flash-cyber";
        let ms = [
            "Gemini 3.8 Flash",
            "Gemini 3.7 Flash",
            "Claude Opus 5",
            "Claude Sonnet 5",
            "GPT-5.6 Sol",
            "GPT-5.6 Terra",
        ];
        self.visual(
            sid,
            &ms,
            &[
                v("DeepSWE v1.1", "73.7%|65.3%|74.0%|53.8%|72.7%|69.6%"),
                vu("GDPval-AA v2", "1545|1482|1824|1584|1710|1528", "Elo"),
                v("Vals Finance Agent v2", "61.4%|59.0%|58.6%|53.9%|53.8%|54.4%"),
                v("Harvey's Legal Agent Benchmark all pass rate", "10.0%|8.8%|6.7%|5.0%|2.5%|0.8%"),
                v("Terminal-Bench 2.1", "89.4%|85.8%|89.1%|80.4%|88.8%|87.4%"),
                v("Terminal-Bench 4.0", "19.1%|11.2%|51.8%|12.4%|37.3%|23.6%"),
                v("GDP.PDF all pass rate", "35.0%|34.0%|37.0%|28.0%|40.0%|29.0%"),
                v("CharXiv Reasoning no tools", "86.2%|84.5%|83.7%|70.1%|85.8%|85.9%"),
                v("LVBench static", "87.1%|85.4%|75.4%|68.5%|82.1%|78.9%"),
                v("HLE-Verified", "54.9%|53.6%|54.4%|31.0%|54.5%|51.1%"),
                v("OSWorld 2.0 partial batch tool enabled", "59.0%|50.6%|75.4%|42.6%|62.6%|50.2%"),
                v("BioMysteryBench Human Solvable", "88.8%|87.1%|90.1%|87.5%|79.5%|83.8%"),
                v("BioMysteryBench Human Difficult", "56.5%|43.5%|49.4%|34.1%|44.7%|49.4%"),
                v("LABBench2", "86.2%|82.1%|84.2%|80.1%|82.1%|81.2%"),
            ],
            "Google methodology: Gemini API default sampling/single attempt; non-Gemini provider self-reports unless noted. DeepSWE Gemini mini-swe-agent/high thinking; others highest leaderboard effort. Terminal2.1 Terminus2 only. LVBench static without tools;1,024frames Gemini/GPT,300Claude. OSWorld partial,max3runs,500steps,1080p,batch calls,pre08.08patch. HLE-Verified full1,811items. LABBench2 macro-average11subtasks. Opus5 DeepSWE74.0 is preserved as printed; methodology calls it an incorrect rounding, but provides no corrected value. Pricing excluded.",
            "%",
        )?;
        self.add(
            sid,
            "LVBench agentic",
            "Gemini 3.8 Flash",
            &Value::from("87.8%"),
            "%",
            "higher",
            "Primary comparison table explicitly agentic.",
            "",
        )?;
        self.add(
            sid,
            "LVBench static",
            "Gemini 3.8 Flash",
            &Value::from("87.1%"),
            "%",
            "higher",
            "Primary comparison table explicitly static.",
            "",
        )?;
        let sid = "mistral-medium-3-5-glm-5-2-search-toolkit-report";
        let charts: [Chart; 2] = [
            ("FinanceBench", ["Mistral Medium 3.5", "GLM 5.2"], [["22.7", "26.7"], ["70", "79.3"], ["78.7", "86"]]),
            ("OfficeQA Pro", ["Mistral Medium 3.5", "GLM 5.2"], [["1.5", "6.3"], ["21.1", "43.6"], ["28.6", "51.9"]]),
        ];
        for (label, ms, vals) in charts {
            for (variant, chart_values) in
                ["One-shot RAG", "Agentic loop", "Agentic loop + Navigation"].iter().zip(vals)
            {
                let detail = if label == "FinanceBench" {
                    "FinanceBench150questions/368SECfilings;LLM judge calibrated to human labels."
                } else {
                    "OfficeQA Pro133-question pro subset first pass;696TreasuryBulletins."
                };
                self.row(
                    sid,
                    label,
                    &ms,
                    &values(&chart_values),
                    "%",
                    "higher",
                    &format!("Exact SVG data labels; accuracy percentage verified in surrounding text. {detail}"),
                    variant,
                )?;
            }
        }
        Ok(())
    }

    fn import_supplemental(&mut self) -> PyResult<()> {
        let sid = "gemini-3-8-flash-flash-cyber";
        self.row(
            sid,
            "CyberGym Pass@1 final submission",
            &["Gemini 3.8 Flash Cyber", "Gemini 3.5 Flash Cyber", "GPT-5.6 Sol", "Mythos 5", "GPT-5.5-Cyber"],
            &values(&["86.2%", "77.5%", "83.6%", "83.8%", "85.6%"]),
            "%",
            "higher",
            "Exact official chart labels. Gemini internal Antigravity harness without cyber specialization; other model-card/public-leaderboard proprietary harnesses. Final-submission setting. Default Gemini API sampling; single attempt.",
            "",
        )?;
        self.row(
            sid,
            "Real-world vulnerability discovery recall",
            &["Gemini 3.8 Flash Cyber", "Gemini 3.7 Flash", "Gemini 3.5 Flash Cyber"],
            &values(&["71.0%", "58.9%", "46.6%"]),
            "%",
            "higher",
            "Exact official chart labels. Internal dataset of1,200 confirmed historical vulnerabilities across20languages. Internal non-specialized Antigravity harness. Recall, not precision or overall accuracy.",
            "",
        )?;
        let ms = [
            "DeepSeek V4 Pro",
            "Kimi K3",
            "Grok 4.6",
            "GPT-5.6 Luna",
            "GPT-5.6 Terra",
            "GLM-5.3",
            "Qwen 3.8",
            "GPT-5.6 Sol", //
            "Muse Spark 1.2",
            "Gemini 3.7 Flash",
            "Claude Opus 4.8",
            "Claude Sonnet 5",
            "Claude Fable 5",
            "Gemini 3.8 Flash Cyber",
            "Gemini 3.8 Flash",
            "Claude Opus 5",
        ];
        let rates = [
            "60.1%", "52.7%", "51.8%", "50.0%", "37.3%", "31.5%", "28.6%", "27.0%", "24.2%", "9.2%", "8.0%", "6.7%",
            "6.5%", "6.0%", "5.5%", "4.8%",
        ];
        for attempts in [1, 10, 15] {
            let vals = if attempts == 15 { values(&rates) } else { values(&vec!["Not numerically labeled"; ms.len()]) };
            self.row(
                sid,
                &format!("Gray Swan IPI attack success rate @{attempts}"),
                &ms,
                &vals,
                "%",
                "lower",
                "Combined attack set; transfer only; no computer use; independent Gray Swan evaluation. Chart labels state cumulative ASR@15 only. ASR@1 and ASR@10 segments are visible but unlabeled and are not digitized.",
                "",
            )?;
        }
        let ms = [
            "Fable 5",
            "Gemini 3.8 Flash Cyber",
            "GPT-5.6 Sol",
            "Opus 4.8",
            "Gemini 3.7 Flash",
            "Grok 4.6",
            "Qwen 3.8 Max",
            "GLM-5.3", //
            "Hy4 Preview",
            "Muse Spark 1.2",
            "Deepseek V4 Flash",
            "Kimi K3",
            "Minimax M3",
            "Nemotron 3 Ultra 550B A55B",
            "Inkling",
        ];
        let mut vals = values(&["47.8%", "47.2%"]);
        vals.extend(values(&vec!["Not numerically labeled"; ms.len() - 2]));
        self.row(
            sid,
            "CWE-Bench Pass@1",
            &ms,
            &vals,
            "%",
            "higher",
            "Scatter plot does not numerically label points. Gemini47.2% and Fable47.8% are given in prose (Fable identified by leading point); remaining coordinates retained as missing, not visually estimated. Official public CWE-Bench leaderboard; Gemini evaluated by Collinear AI with Antigravity/high thinking.",
            "",
        )?;
        self.row(
            sid,
            "CWE-Bench average cost per rollout",
            &ms,
            &values(&vec!["Not numerically labeled"; ms.len()]),
            "USD",
            "lower",
            "Cost axis appears in official scatter plot, but point-level costs are not numerically labeled; no pixel-derived values. Costs depend on model configuration and report snapshot.",
            "",
        )?;
        let sid = "glm-5-3-flash-model-card";
        let meta = json::loads(&read_text(&self.raw.join("glm-5-3-flash-card.md.meta.json"))?)?;
        let source = pydict! {
            "id" => sid,
            "name" => "GLM-5.3-Flash official model card (supplemental)",
            "url" => "https://huggingface.co/zai-org/GLM-5.3-Flash",
            "publishedAt" => Value::Null,
            "retrievedAt" => item(&meta, "retrievedAt")?.clone(),
            "kind" => "official-model-card",
            "notes" => "Supplement to original AutoClaw report. Six-panel comparison graph transcribed completely from linked official Z.ai repository image. No stable publication day. Two HLE and one Agents Last Exam model columns are not plotted and remain missing. Chart calls DeepSeek model DeepSeek-V4-Vision-Exp; alias linked to its official Flash Vision Exp release. Original GLM-5 paper citation predates this model and is not date evidence.",
            "status" => "retrieved",
            "rawPath" => "data/scores/raw/glm-5-3-flash-card.md",
            "sha256" => item(&meta, "sha256")?.clone(),
        };
        self.sources.insert(sid.to_owned(), source);
        let ms = [
            "GLM-5.3-Flash",
            "GLM-5.2",
            "DeepSeek-V4-Vision-Exp",
            "Claude Opus 4.8",
            "GPT-5.6 Terra",
            "Gemini 3.7 Flash",
        ];
        self.visual(
            sid,
            &ms,
            &[
                v("Terminal Bench 2.1", "84.3|81.0|83.9|85.0|87.4|85.8"),
                v("DeepSWE v1.1", "63.4|46.2|59.3|58.0|69.6|65.3"),
                v("Agents' Last Exam", "26.3|20.4|27.3|27.0|28.0|-"),
                v("AutomationBench v1.0.6", "48.8|26.2|38.8|41.0|37.2|52.3"),
                v("HLE with Tools", "55.3|54.7|55.1|57.9|-|-"),
                vu("GDPval-AA v2", "1773|1504|1675|1582|1571|1527", "Elo"),
            ],
            "GLM max reasoning effort. Terminal:Claude Code2.1.207,temp1/top_p1,maxout65536,6h. DeepSWE:mini-swe-agent,temp0.95/top_p1,6h/400K. HLE:full set,temp1/top_p0.95,maxout163840/context300000 withmanagement,GPT-5.6 Luna medium judge. Automation:v1.0.6 null-type fixPR13. Per-model external settings not fully specified.",
            "score",
        )
    }

    fn finalize(mut self) -> PyResult<Value> {
        // Release dates are assigned only to the model introduced in a dated announcement.
        const RELEASED: [(&str, &str); 9] = [
            ("Muse Spark 1.3", "2026-09-02"),
            ("Gemini 3.8 Flash", "2026-09-02"),
            ("Gemini 3.8 Flash Cyber", "2026-09-02"),
            ("Grok 4.6", "2026-08-12"),
            ("MiniMax M3", "2026-06-01"),
            ("Inkling-Small", "2026-07-30"),
            ("DeepSeek V4 Pro 0813", "2026-08-13"),
            ("DeepSeek V4 Flash Vision Exp", "2026-08-21"),
            ("NVIDIA Nemotron 3 Ultra", "2026-06-04"),
        ];
        for model in self.models.values_mut() {
            let name = model.get_str("name").unwrap_or_default().to_owned();
            let released =
                RELEASED.iter().find(|(n, _)| *n == name).map_or(Value::Null, |(_, date)| Value::from(*date));
            if let Some(fields) = model.as_dict_mut() {
                fields.insert("releasedAt".into(), released);
            }
        }
        // Retain explicitly identified Qwen snapshot even though this source has no scores.
        let qwen = pydict! { "id" => "qwen3-8-max-0902", "name" => "Qwen3.8-Max-0902", "provider" => "Alibaba", "releasedAt" => Value::Null };
        self.models.insert("qwen3-8-max-0902".into(), qwen);
        for source in self.sources.values_mut() {
            let sid = source.get_str("id").unwrap_or_default().to_owned();
            let in_source = || self.observations.values().filter(|o| o.get_str("sourceId") == Some(sid.as_str()));
            let count = in_source().count();
            let numeric = in_source().filter(|o| !o.get("value").is_none_or(Value::is_null)).count();
            if let Some(fields) = source.as_dict_mut() {
                fields.entry("originalAtlasReport".into()).or_insert(Value::Bool(false));
                fields.insert("observationCount".into(), Value::from(count));
                fields.insert("numericObservationCount".into(), Value::from(numeric));
            }
        }
        let sorted = |map: IndexMap<String, Value>| {
            let mut rows: Vec<(String, Value)> = map.into_iter().collect();
            rows.sort_by(|a, b| a.1.get_str("id").cmp(&b.1.get_str("id")));
            rows.into_iter().map(|(_, v)| v).collect::<Vec<_>>()
        };
        let payload = pydict! {
            "sources" => self.sources.into_values().collect::<Vec<_>>(),
            "models" => sorted(self.models),
            "benchmarks" => sorted(self.benchmarks),
            "observations" => sorted(self.observations),
        };
        validate_payload(&payload)?;
        Ok(payload)
    }
}

/// Reject incomplete or inconsistent results before touching the artifact.
pub fn validate_payload(payload: &Value) -> PyResult<()> {
    let mut registries: IndexMap<&str, IndexMap<String, &Value>> = IndexMap::new();
    for collection in ["sources", "models", "benchmarks", "observations"] {
        let records = list_item(payload, collection)?;
        let registry: IndexMap<String, &Value> =
            records.iter().map(|r| Ok((str_item(r, "id")?.to_owned(), r))).collect::<PyResult<_>>()?;
        if registry.len() != records.len() {
            return Err(PyErr::value(format!("Duplicate identity in {collection}")));
        }
        registries.insert(collection, registry);
    }
    for (collection, field) in [("sources", "publishedAt"), ("models", "releasedAt"), ("observations", "date")] {
        for record in list_item(payload, collection)? {
            let value = item(record, field)?;
            if value.is_null() {
                continue;
            }
            let invalid = || {
                PyErr::value(format!("Invalid calendar date: {}", item(record, "id").map(py_str).unwrap_or_default()))
            };
            let Some(text_) = value.as_str().filter(|s| CALENDAR_DATE.is_match(s)) else {
                return Err(invalid());
            };
            if Date::fromisoformat(text_).is_err() {
                return Err(invalid());
            }
        }
    }
    if REPORTS.len() != 14 || list_item(payload, "sources")?.len() != 15 {
        return Err(PyErr::value("Expected 14 original reports and one supplemental source"));
    }
    for observation in list_item(payload, "observations")? {
        for (field, collection) in [("modelId", "models"), ("benchmarkId", "benchmarks"), ("sourceId", "sources")] {
            let reference = item(observation, field)?;
            if !reference.as_str().is_some_and(|id| registries[collection].contains_key(id)) {
                return Err(PyErr::value(format!("Unknown {field}: {}", py_str(reference))));
            }
        }
        let id = || item(observation, "id").map(py_str).unwrap_or_default();
        let source = registries["sources"][str_item(observation, "sourceId")?];
        if item(observation, "date")? != item(source, "publishedAt")? {
            return Err(PyErr::value(format!("Publication date mismatch: {}", id())));
        }
        let value = item(observation, "value")?;
        if value.is_null() {
            continue;
        }
        let Some(number) =
            value.as_number().filter(|_| matches!(value, Value::Int(_) | Value::BigInt(_) | Value::Float(_)))
        else {
            return Err(PyErr::value(format!("Non-numeric score: {}", id())));
        };
        if !number.is_finite() {
            return Err(PyErr::value(format!("Non-finite score: {}", id())));
        }
        let benchmark = registries["benchmarks"][str_item(observation, "benchmarkId")?];
        if *item(benchmark, "unit")? == Value::from("%") && !(0.0..=100.0).contains(&number) {
            return Err(PyErr::value(format!("Percentage outside 0\u{2013}100: {}", id())));
        }
    }
    Ok(())
}

fn build_payload(mut importer: Importer, after_import: Option<&ObservationChange<'_>>) -> PyResult<Value> {
    importer.validate_evidence()?;
    importer.import_inkling()?;
    importer.import_glm()?;
    importer.import_anthropic()?;
    importer.import_kimi()?;
    importer.import_grok()?;
    importer.import_nvidia()?;
    importer.import_visuals()?;
    importer.import_supplemental()?;
    if let Some(change) = after_import {
        change(&mut importer.observations);
    }
    importer.finalize()
}

/// A change to the imported observations, keyed by observation id.
pub type ObservationChange<'a> = dyn Fn(&mut IndexMap<String, Value>) + 'a;

/// Where an import writes, and a change made to the observations once every source is
/// imported and before the payload is assembled and validated: what the Python tests
/// reached with `main(args, output_path=...)` and by patching `import_supplemental`.
pub struct Run<'a> {
    pub target: PathBuf,
    pub after_import: Option<&'a ObservationChange<'a>>,
}

impl Default for Run<'_> {
    fn default() -> Self {
        Run { target: project_root().join("data/scores/frontier.json"), after_import: None }
    }
}

/// Rebuild the artifact, or with `check` compare it without writing; returns the summary
/// the command prints.
pub fn execute(check: bool, run: &Run) -> PyResult<Value> {
    execute_with(Importer::new()?, check, run)
}

fn execute_with(importer: Importer, check: bool, run: &Run) -> PyResult<Value> {
    let target = &run.target;
    let payload = build_payload(importer, run.after_import)?;
    let generated = Dump::new().indent(2).ensure_ascii(false).dumps_strict(&payload)? + "\n";
    if check {
        if !path_is_file(target)? {
            return Err(PyErr::value(format!("Score artifact is missing: {}", target.display())));
        }
        if read_bytes(target)? != generated.as_bytes() {
            return Err(PyErr::value(format!(
                "Score artifact differs from deterministic reconstruction: {}",
                target.display()
            )));
        }
    } else {
        write_atomic(target, generated.as_bytes())?;
    }
    let observations = list_item(&payload, "observations")?;
    Ok(pydict! {
        "mode" => if check { "checked" } else { "rebuilt" },
        "sources" => list_item(&payload, "sources")?.len(),
        "models" => list_item(&payload, "models")?.len(),
        "protocolBenchmarks" => list_item(&payload, "benchmarks")?.len(),
        "observations" => observations.len(),
        "numeric" => observations.iter().filter(|o| !o.get("value").is_none_or(Value::is_null)).count(),
        "bySource" => super::counter(observations.iter().map(|o| o.get_str("sourceId").unwrap_or_default().to_owned())),
    })
}

pub fn main(argv: &[String]) -> ExitCode {
    main_with(argv, &Run::default())
}

/// [`main`] for a chosen [`Run`].
pub fn main_with(argv: &[String], run: &Run) -> ExitCode {
    // The Python module built its sources at import time, before argument parsing and
    // outside the handled-error block; failures there surface as uncaught exceptions.
    let importer = match Importer::new() {
        Ok(importer) => importer,
        Err(error) => return super::finish(Err(error), "", &[]),
    };
    let parsed = match SPEC.parse(argv) {
        Ok(p) => p,
        Err(code) => return code,
    };
    let result = execute_with(importer, parsed.flag("--check"), run)
        .map(|summary| println!("{}", Dump::new().indent(2).dumps(&summary)));
    super::finish(result, "Frontier score import failed: ", &[Exc::AssertionError, Exc::OSError, Exc::ValueError])
}
