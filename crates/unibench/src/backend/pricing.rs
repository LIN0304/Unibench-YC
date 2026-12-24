//! Conservative, source-specific public token-price adapters. No network or writes.
//!
//! An adapter accepts a complete official document, validates identities and table
//! headers, then returns a new ledger. Unsupported or changed layouts fail closed; the
//! caller must preserve the previous ledger and mark its affected rows stale.
//!
//! Errors keep Python's exception classes and messages: the service marks prices stale
//! for `ValueError`, `KeyError` and `TypeError`, fails the refresh for anything else, and
//! shows the message.

use std::cell::OnceCell;
use std::collections::HashSet;
use std::sync::LazyLock;

use indexmap::IndexMap;
use regex::Regex;

use crate::pipeline::sha256_hex;
use crate::py::dt::DateTime;
use crate::py::html::{Attrs, Handler, HtmlParser, attr};
use crate::py::json::{self, Dict, JsonErrorKind, Value};
use crate::py::num::{float_g, int_to_float, py_float};
use crate::py::obj::{HashKey, contains, dict_get, get_or, hash_key, item, iterate, py_repr, py_str};
use crate::py::re::{digit_class, findall, findall_lookahead, space_class, word_class};
use crate::py::text::{self, collapse_ws, repr_str_list};
use crate::py::{Exc, PyErr, PyResult};
use crate::{pydict, pylist};

/// Largest accepted pricing page.
pub const MAX_PRICING_BYTES: usize = 5 * 1024 * 1024;
/// Largest accepted supplementary billing-condition page.
pub const MAX_CONDITION_BYTES: usize = 4 * 1024 * 1024;
/// Nested JSON containers CPython decodes on the service's refresh path (a ThreadPoolExecutor
/// worker calling `refresh_one`) before its C recursion budget raises `RecursionError`.
/// Measured at every decoding site: island metadata in the pricing and billing-condition
/// pages, Mistral flight chunks and the Mistral pricing object all decode 9996 levels.
const JSON_DEPTH: usize = 9996;

/// Compile a reviewed pattern written with Python's `\d` and `\s` (outside character
/// classes), expanded to CPython's Unicode definitions of digits and whitespace.
fn py_regex(pattern: &str) -> Regex {
    let expanded =
        pattern.replace(r"\d", &format!("[{}]", digit_class())).replace(r"\s", &format!("[{}]", space_class()));
    Regex::new(&expanded).expect("reviewed pattern compiles")
}

macro_rules! pattern {
    ($name:ident, $source:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| py_regex($source));
    };
}

pattern!(MONEY, r"^\$\s*(\d+(?:\.\d+)?)(?:\s*/\s*(?:MTok|M tokens))?\z");
pattern!(OPENAI_BLOCK, r"(Prompts with (?:more than |>).*?) Modalities");
pattern!(
    OPENAI_VALUES,
    r"Text tokens Per 1M tokens Input \$(\d+(?:\.\d+)?) Cached input \$(\d+(?:\.\d+)?)(?: Cache writes \$(\d+(?:\.\d+)?))? Output \$(\d+(?:\.\d+)?)"
);
pattern!(
    CLAUDE_SUPPORTED,
    r"Context window sizes by model .*?(Claude Fable 5\.1, .*?) have a 1M-token context window\."
);
pattern!(CLAUDE_BLOCK, r"(Context window sizes by model .*?) A single request can include");
// `(...)(?=​ 图像生成)`: the look-ahead is matched as a tail (see `findall_lookahead`).
pattern!(QWEN_BLOCK, "(按百万 token 计费，输入和输出分别计价。.*?)\u{200b} 图像生成");
pattern!(
    DEEPSEEK_SCHEDULE,
    r"Off-peak rates are half of the peak rates\. (.*?) \(\d+\) For more details on concurrency limits,"
);
pattern!(
    KIMI,
    r"Pricing is \$(\d+(?:\.\d+)?)/MTok for cache-hit input, \$(\d+(?:\.\d+)?)/MTok for cache-miss input, and \$(\d+(?:\.\d+)?)/MTok for output\."
);
pattern!(
    HY4,
    r"API pricing is set at USD (\d+(?:\.\d+)?) per million input tokens, USD (\d+(?:\.\d+)?) per million output tokens and USD (\d+(?:\.\d+)?) per million tokens for cache hits\."
);
pattern!(
    GROK,
    r"Pricing starts at \$(\d+(?:\.\d+)?) per million input tokens and \$(\d+(?:\.\d+)?) per million output tokens\. Additionally, there is a fast variant which is twice the price\."
);
pattern!(QWEN_SECTION, r"定价 模型 内置工具 (.*?) 速率限制与上下文");
pattern!(
    QWEN_RATES,
    r"(?:输入(?:（缓存命中）|（Batch File）)?|输出(?:（Batch File）)?|显式缓存创建|显式缓存命中) ¥ \d+(?:\.\d+)? /M tokens"
);
pattern!(QWEN_BATCH_CHAT, r"(?:输入|输出)（Batch Chat\) 限时5折 ¥ \d+(?:\.\d+)? ¥ \d+(?:\.\d+)? /M tokens");
pattern!(QWEN_CHAT_INPUT, r"输入（Batch Chat\) 限时5折 ¥ (\d+(?:\.\d+)?) ¥ (\d+(?:\.\d+)?) /M tokens");
pattern!(QWEN_CHAT_OUTPUT, r"输出（Batch Chat\) 限时5折 ¥ (\d+(?:\.\d+)?) ¥ (\d+(?:\.\d+)?) /M tokens");
pattern!(XIAOMI_CACHE, r"Cache Write: (.*?) ASR series models");
pattern!(XIAOMI_CNY, r"¥(\d+(?:\.\d+)?)");
pattern!(TINKER_INPUT, r"\$(\d+(?:\.\d+)?) \$(\d+(?:\.\d+)?) \(cached\)");
pattern!(GEMINI_RATE, r"^\$(\d+(?:\.\d+)?) through December 31, 2026\. \$(\d+(?:\.\d+)?) starting January 1, 2027\.\z");
pattern!(
    GEMINI_CACHE,
    r"^\$(\d+(?:\.\d+)?) through December 31, 2026\. \$(\d+(?:\.\d+)?) starting January 1, 2027\. \$(\d+(?:\.\d+)?) / 1,000,000 tokens per hour \(storage price\) through December 31, 2026\. \$(\d+(?:\.\d+)?) / 1,000,000 tokens per hour \(storage price\) starting January 1, 2027\.\z"
);
pattern!(MISTRAL_PUSH, r"self\.__next_f\.push\((\[.*?\])\)</script>");

/// `(<h2\b[^>]*id="gemini-3\.8-flash"[^>]*>[\s\S]*?)(?=<h2\b)`. After `<h2` the word
/// boundary means "not a (Python) word character", so the first character of `[^>]*`
/// is consumed explicitly; the look-ahead is matched as a tail.
static GEMINI_SECTION: LazyLock<Regex> = LazyLock::new(|| {
    let w = word_class();
    Regex::new(&format!(r#"(<h2[^{w}>][^>]*id="gemini-3\.8-flash"[^>]*>(?s:.)*?)<h2(?:[^{w}]|\z)"#))
        .expect("reviewed pattern compiles")
});

/// `<title\b[^>]*>\s*TITLE\s*</title>` for an exact OpenAI model page title.
fn openai_title(title: &str) -> Regex {
    let (w, s) = (word_class(), space_class());
    let literal = regex::escape(&format!("{title} Model | OpenAI API"));
    Regex::new(&format!("<title(?:[^{w}>][^>]*)?>[{s}]*{literal}[{s}]*</title>")).expect("reviewed pattern compiles")
}

const OPENAI_CONDITIONS: [(&str, &str, &str); 4] = [
    ("gpt-6-astra", "openai-context-conditions", "gpt-6-astra"),
    ("gpt-5-6-sol", "openai-context-sol", "gpt-5.6-sol"),
    ("gpt-5-6-terra", "openai-context-terra", "gpt-5.6-terra"),
    ("gpt-5-6-luna", "openai-context-luna", "gpt-5.6-luna"),
];

/// A fixed supplemental document that must be fetched with a price check.
#[derive(Clone, Debug, PartialEq)]
pub struct Dependency {
    pub id: &'static str,
    pub url: String,
    /// The linked model identities, as the source descriptor lists them.
    pub model_ids: Value,
}

impl Dependency {
    pub fn to_value(&self) -> Value {
        pydict! { "id" => self.id, "url" => self.url.clone(), "modelIds" => self.model_ids.clone() }
    }
}

/// A fetched billing-condition document, as the service hands it over.
#[derive(Clone, Debug)]
pub struct ConditionDocument {
    pub body: Vec<u8>,
    pub content_type: String,
    pub checked_at: String,
    /// Where the fixed URL led after redirects; recorded, not used by the adapters.
    pub final_url: String,
}

/// Billing-condition documents keyed by their fixed URL.
pub type ConditionDocuments = IndexMap<String, ConditionDocument>;

/// `source.get('pricedModelIds', source.get('modelIds', []))`.
fn priced_ids(source: &Value) -> PyResult<Value> {
    let linked = get_or(source, "modelIds", pylist![])?;
    get_or(source, "pricedModelIds", linked)
}

/// `value[:]`.
fn slice_copy(value: &Value) -> PyResult<Value> {
    match value {
        Value::List(_) | Value::Str(_) => Ok(value.clone()),
        Value::Dict(_) => Err(PyErr::new(Exc::KeyError, "slice(None, None, None)")),
        other => Err(PyErr::type_error(format!("'{}' object is not subscriptable", other.type_name()))),
    }
}

/// `value[0]`.
fn first_item(value: &Value) -> PyResult<Value> {
    match value {
        Value::List(items) => {
            items.first().cloned().ok_or_else(|| PyErr::new(Exc::IndexError, "list index out of range"))
        }
        Value::Str(s) => s
            .chars()
            .next()
            .map(|c| Value::Str(c.to_string()))
            .ok_or_else(|| PyErr::new(Exc::IndexError, "string index out of range")),
        Value::Dict(_) => Err(PyErr::new(Exc::KeyError, "0")),
        other => Err(PyErr::type_error(format!("'{}' object is not subscriptable", other.type_name()))),
    }
}

/// Fixed supplemental documents needed to verify advertised live conditions.
pub fn condition_sources(source: &Value) -> PyResult<Vec<Dependency>> {
    let model_ids = priced_ids(source)?;
    match dict_get(source, "id")?.and_then(Value::as_str) {
        Some("openai-api-pricing") => {
            let mut dependencies = Vec::new();
            for (model_id, id, api_id) in OPENAI_CONDITIONS {
                if contains(&model_ids, &Value::from(model_id))? {
                    dependencies.push(Dependency {
                        id,
                        url: format!("https://developers.openai.com/api/docs/models/{api_id}"),
                        model_ids: pylist![model_id],
                    });
                }
            }
            Ok(dependencies)
        }
        Some("anthropic-api-pricing") => {
            let linked: Vec<Value> = iterate(&model_ids)?
                .iter()
                .filter(|m| matches!(m.as_str(), Some("claude-fable-5-1" | "claude-mythos-5-1")))
                .cloned()
                .collect();
            if linked.is_empty() {
                return Ok(Vec::new());
            }
            Ok(vec![Dependency {
                id: "anthropic-context-conditions",
                url: "https://platform.claude.com/docs/en/build-with-claude/context-windows".to_owned(),
                model_ids: Value::List(linked),
            }])
        }
        Some("qwen-api-pricing" | "qwen-flash-api-pricing") => Ok(vec![Dependency {
            id: "qwen-billing-conditions",
            url: "https://platform.qianwenai.com/docs/developer-guides/getting-started/pricing".to_owned(),
            model_ids: slice_copy(&model_ids)?,
        }]),
        _ => Ok(Vec::new()),
    }
}

/// A parsed table: rows of whitespace-collapsed cell texts.
pub type Table = Vec<Vec<String>>;

/// The `id` of the latest `h1`, `h2` and `h3`: absent, `None` (an `id` without a value)
/// or the text.
type Headings = [Option<Option<String>>; 3];

/// Tables and text of a pricing page, collected like the Python `HTMLParser` subclass:
/// `script`, `style`, `sup`, `del` and `s` content is skipped; each table remembers the
/// OpenAI service tier and the headings in force where it starts.
pub struct PriceDocument {
    pub tables: Vec<Table>,
    table_tiers: Vec<Value>,
    parts: Vec<String>,
    table: Option<Table>,
    row: Option<Vec<String>>,
    cell: Option<Vec<String>>,
    skip: Vec<String>,
    island_tier: Value,
    heading_ids: Headings,
    table_headings: Vec<Headings>,
    raw_html: String,
    checked_at: Value,
    condition_rates: IndexMap<String, Vec<Option<f64>>>,
    text: OnceCell<String>,
}

impl Default for PriceDocument {
    fn default() -> Self {
        Self::new()
    }
}

/// The `AttributeError` of appending to a row or table that a mis-nested end tag closed.
fn no_append() -> PyErr {
    PyErr::new(Exc::AttributeError, "'NoneType' object has no attribute 'append'")
}

/// `json.loads(attr['props'])['tier'][1]` with the Python failure modes folded into one
/// `ValueError`, except `RecursionError`, which the original `except` clause lets through.
fn island_tier(props: Option<&Option<String>>) -> PyResult<Value> {
    let changed = || PyErr::value("OpenAI pricing tier metadata changed");
    let Some(Some(props)) = props else {
        return Err(changed());
    };
    let parsed = match json::loads_within(props, JSON_DEPTH) {
        Ok(parsed) => parsed,
        Err(error) if error.kind == JsonErrorKind::Recursion => return Err(error.into()),
        Err(_) => return Err(changed()),
    };
    match parsed.as_dict().and_then(|d| d.get("tier")) {
        Some(Value::List(items)) => items.get(1).cloned().ok_or_else(changed),
        Some(Value::Str(s)) => s.chars().nth(1).map(|c| Value::Str(c.to_string())).ok_or_else(changed),
        _ => Err(changed()),
    }
}

impl PriceDocument {
    pub fn new() -> Self {
        PriceDocument {
            tables: Vec::new(),
            table_tiers: Vec::new(),
            parts: Vec::new(),
            table: None,
            row: None,
            cell: None,
            skip: Vec::new(),
            island_tier: Value::Null,
            heading_ids: Default::default(),
            table_headings: Vec::new(),
            raw_html: String::new(),
            checked_at: Value::Null,
            condition_rates: IndexMap::new(),
            text: OnceCell::new(),
        }
    }

    /// `doc.feed(html); doc.close()`.
    pub fn parse(html: &str) -> PyResult<Self> {
        let mut document = Self::new();
        let mut parser = HtmlParser::new();
        parser.feed(html, &mut document)?;
        parser.close(&mut document)?;
        Ok(document)
    }

    /// All collected text with whitespace runs collapsed to single spaces.
    pub fn text(&self) -> &str {
        self.text.get_or_init(|| collapse_ws(&self.parts.join(" ")))
    }
}

impl Handler for PriceDocument {
    fn handle_starttag(&mut self, tag: &str, attrs: &Attrs) -> PyResult<()> {
        if matches!(tag, "script" | "style" | "sup" | "del" | "s") {
            self.skip.push(tag.to_owned());
        }
        if !self.skip.is_empty() {
            return Ok(());
        }
        let heading = match tag {
            "h1" => Some(0),
            "h2" => Some(1),
            "h3" => Some(2),
            _ => None,
        };
        if let Some(level) = heading {
            self.heading_ids[level] = Some(attr(attrs, "id").cloned().unwrap_or_else(|| Some(String::new())));
        }
        if tag == "astro-island" {
            let pricing = match attr(attrs, "opts") {
                None => false,
                Some(None) => return Err(PyErr::type_error("argument of type 'NoneType' is not iterable")),
                Some(Some(opts)) => opts.contains("TextTokenPricingTables"),
            };
            if pricing {
                self.island_tier = island_tier(attr(attrs, "props"))?;
            }
        }
        if tag == "table" {
            if self.table.is_some() {
                return Err(PyErr::value("Nested pricing tables are unsupported"));
            }
            self.table = Some(Vec::new());
            self.table_tiers.push(self.island_tier.clone());
            self.table_headings.push(self.heading_ids.clone());
        } else if tag == "tr" && self.table.is_some() {
            self.row = Some(Vec::new());
        } else if matches!(tag, "td" | "th") && self.row.is_some() {
            self.cell = Some(Vec::new());
        }
        Ok(())
    }

    fn handle_endtag(&mut self, tag: &str) -> PyResult<()> {
        if let Some(last) = self.skip.last() {
            if last == tag {
                self.skip.pop();
            }
            return Ok(());
        }
        if tag == "astro-island" {
            self.island_tier = Value::Null;
        } else if matches!(tag, "td" | "th") && self.cell.is_some() {
            let row = self.row.as_mut().ok_or_else(no_append)?;
            row.push(collapse_ws(&self.cell.take().unwrap_or_default().join(" ")));
        } else if tag == "tr" && self.row.is_some() {
            let table = self.table.as_mut().ok_or_else(no_append)?;
            table.push(self.row.take().unwrap_or_default());
        } else if tag == "table"
            && let Some(table) = self.table.take()
        {
            self.tables.push(table);
        }
        Ok(())
    }

    fn handle_data(&mut self, data: &str) -> PyResult<()> {
        if self.skip.is_empty() {
            self.parts.push(data.to_owned());
            if let Some(cell) = self.cell.as_mut() {
                cell.push(data.to_owned());
            }
        }
        Ok(())
    }
}

/// Only accept one explicitly denominated USD token rate, never a prefix.
pub fn money(value: &str) -> PyResult<Option<f64>> {
    if matches!(value, "-" | "\u{2014}" | "Not available") {
        return Ok(None);
    }
    if matches!(value, "Free" | "Free of charge") {
        return Ok(Some(0.0));
    }
    let Some(caps) = MONEY.captures(value) else {
        return Err(PyErr::value(format!("Ambiguous token-price cell: {}", text::prefix_chars(value, 100))));
    };
    let result = py_float(&caps[1])?;
    if !result.is_finite() {
        return Err(PyErr::value("Non-finite token price"));
    }
    Ok(Some(result))
}

/// `list(map(money, cells))`.
fn moneys(cells: &[String]) -> PyResult<Vec<Option<f64>>> {
    cells.iter().map(|cell| money(cell)).collect()
}

/// `math.isclose(a, b)` with the default tolerances.
fn isclose(a: f64, b: f64) -> bool {
    if a == b {
        return true;
    }
    if a.is_infinite() || b.is_infinite() {
        return false;
    }
    let diff = (b - a).abs();
    diff <= (1e-9 * b).abs() || diff <= (1e-9 * a).abs()
}

/// `math.isclose` of possibly missing rates: `None` is not a real number.
fn isclose_rates(a: Option<f64>, b: Option<f64>) -> PyResult<bool> {
    match (a, b) {
        (Some(a), Some(b)) => Ok(isclose(a, b)),
        _ => Err(PyErr::type_error("must be real number, not NoneType")),
    }
}

/// `rate * factor`, where Python names the factor's type in the error for `None`.
fn times(rate: Option<f64>, factor: f64, factor_type: &str) -> PyResult<f64> {
    rate.map(|r| r * factor)
        .ok_or_else(|| PyErr::type_error(format!("unsupported operand type(s) for *: 'NoneType' and '{factor_type}'")))
}

fn missing_row(label: &str) -> PyErr {
    PyErr::value(format!("Missing, duplicate or changed exact pricing row: {label}"))
}

fn unique_row<'a>(
    rows: impl IntoIterator<Item = &'a Vec<String>>,
    label: &str,
    columns: usize,
) -> PyResult<&'a Vec<String>> {
    let mut matches = rows.into_iter().filter(|row| row.first().is_some_and(|first| first == label));
    match (matches.next(), matches.next()) {
        (Some(row), None) if row.len() == columns => Ok(row),
        _ => Err(missing_row(label)),
    }
}

fn unique_table<'a>(document: &'a PriceDocument, header: &[&str]) -> PyResult<&'a Table> {
    let mut matches =
        document.tables.iter().filter(|table| table.first().is_some_and(|first| first.as_slice() == header));
    match (matches.next(), matches.next()) {
        (Some(table), None) => Ok(table),
        _ => Err(PyErr::value(format!("Missing or ambiguous pricing header: {}", repr_str_list(header)))),
    }
}

/// The tables whose header row is exactly `header`, in document order.
fn tables_with<'a>(document: &'a PriceDocument, header: &'a [&str]) -> impl Iterator<Item = &'a Table> {
    document.tables.iter().filter(move |table| table.first().is_some_and(|first| first.as_slice() == header))
}

fn rate(value: Option<f64>) -> Value {
    Value::from(value)
}

fn tier(
    id: impl Into<String>,
    label: impl Into<String>,
    input: Value,
    cached: Value,
    output: Value,
    conditions: impl Into<String>,
    extra: Vec<(&str, Value)>,
) -> Dict {
    let mut tier = Dict::new();
    tier.insert("id".into(), Value::Str(id.into()));
    tier.insert("label".into(), Value::Str(label.into()));
    tier.insert("currency".into(), Value::from("USD"));
    tier.insert("input".into(), input);
    tier.insert("cachedInput".into(), cached);
    tier.insert("output".into(), output);
    tier.insert("conditions".into(), Value::Str(conditions.into()));
    for (key, value) in extra {
        tier.insert(key.to_owned(), value);
    }
    tier
}

/// `dict(tier, currency='CNY')`.
fn cny(mut tier: Dict) -> Dict {
    tier.insert("currency".into(), Value::from("CNY"));
    tier
}

fn ambiguous(label: &str) -> PyErr {
    PyErr::value(format!("Missing or ambiguous {label} pricing statement"))
}

/// The one match of `re` in `text`, as its group texts.
fn exact_match(re: &Regex, text: &str, label: &str) -> PyResult<Vec<String>> {
    let mut matches = findall(re, text);
    if matches.len() != 1 {
        return Err(ambiguous(label));
    }
    Ok(matches.swap_remove(0))
}

/// [`exact_match`] for a one-group pattern that ends in an emulated look-ahead.
fn exact_lookahead(re: &Regex, text: &str, label: &str) -> PyResult<String> {
    let mut matches = findall_lookahead(re, text, 1);
    if matches.len() != 1 {
        return Err(ambiguous(label));
    }
    Ok(matches.swap_remove(0).swap_remove(0))
}

/// The one group of [`exact_match`].
fn exact_text(re: &Regex, text: &str, label: &str) -> PyResult<String> {
    Ok(exact_match(re, text, label)?.swap_remove(0))
}

fn decimal(text: &str) -> PyResult<f64> {
    py_float(text)
}

/// Verified billing-condition evidence and the OpenAI model-page rates it carried.
type ConditionEvidence = (Vec<Value>, IndexMap<String, Vec<Option<f64>>>);

fn metadata_error() -> PyErr {
    PyErr::value("Invalid billing-condition document metadata")
}

/// Reject missing, stale or changed supplementary billing conditions.
fn validate_condition_documents(
    source: &Value,
    documents: Option<&ConditionDocuments>,
    checked_at: &Value,
) -> PyResult<ConditionEvidence> {
    let mut verified = Vec::new();
    let mut openai_rates = IndexMap::new();
    for dependency in condition_sources(source)? {
        let Some(response) = documents.and_then(|documents| documents.get(&dependency.url)) else {
            return Err(PyErr::value(format!("Missing current billing-condition document: {}", dependency.id)));
        };
        let body = &response.body;
        if body.is_empty() || body.len() > MAX_CONDITION_BYTES {
            return Err(PyErr::value("Invalid or oversized billing-condition document"));
        }
        if !text::lower(&response.content_type).contains("html") {
            return Err(PyErr::value("Billing-condition document is not HTML"));
        }
        let Value::Str(reference) = checked_at else {
            return Err(PyErr::value("Invalid billing-condition retrieval timestamp"));
        };
        let retrieved = DateTime::fromisoformat(&response.checked_at.replace('Z', "+00:00"))?;
        let reference = DateTime::fromisoformat(&reference.replace('Z', "+00:00"))?;
        let current = match (reference.epoch_micros(), retrieved.epoch_micros()) {
            (Some(reference), Some(retrieved)) => (-30_000_000..=180_000_000).contains(&(reference - retrieved)),
            _ => false,
        };
        if !current {
            return Err(PyErr::value("Billing-condition document was not retrieved with this price check"));
        }
        let html = json::decode_utf8_strict(body).map_err(|_| metadata_error())?;
        let document = PriceDocument::parse(&html).map_err(|error| match error.exc {
            Exc::KeyError | Exc::TypeError | Exc::UnicodeDecodeError => metadata_error(),
            _ => error,
        })?;
        let text = document.text();
        if dependency.id.starts_with("openai-context") {
            let model = first_item(&dependency.model_ids)?;
            let model_id = model.as_str().unwrap_or_default();
            let title = match model_id {
                "gpt-6-astra" => "GPT-6 Astra",
                "gpt-5-6-sol" => "GPT-5.6 Sol",
                "gpt-5-6-terra" => "GPT-5.6 Terra",
                "gpt-5-6-luna" => "GPT-5.6 Luna",
                _ => return Err(PyErr::new(Exc::KeyError, py_repr(&model))),
            };
            if !openai_title(title).is_match(&html) {
                return Err(PyErr::value("OpenAI condition-document model identity changed"));
            }
            let context = if model_id == "gpt-6-astra" {
                "Prompts with more than 272K input tokens are priced at 2x input and cache rates and 1.5x output for the full request."
            } else {
                "Prompts with >272K input tokens are priced at 2x input and 1.5x output for the full request."
            };
            if !text.contains(context)
                || !text.contains("Cache writes are billed at 1.25x the uncached input token rate.")
            {
                return Err(PyErr::value("OpenAI context threshold or cache-write billing condition changed"));
            }
            let block = exact_text(&OPENAI_BLOCK, text, "OpenAI billing-condition paragraph")?;
            let expected = if model_id == "gpt-6-astra" {
                "c63b2795843c766387bb5a692c37b0e49886a01d066a5c4ef260f8309c9be78e"
            } else {
                "8f29309ac80b73b278d93915f08d9aa00ddea164744f073713509b9c07840ec1"
            };
            if sha256_hex(block.as_bytes()) != expected {
                return Err(PyErr::value(
                    "OpenAI billing-condition paragraph changed; review new exceptions before refreshing",
                ));
            }
            let values = exact_match(&OPENAI_VALUES, text, "OpenAI model-page prices")?;
            let rates = values
                .iter()
                .map(|value| if value.is_empty() { Ok(None) } else { decimal(value).map(Some) })
                .collect::<PyResult<Vec<_>>>()?;
            openai_rates.insert(model_id.to_owned(), rates);
            if model_id == "gpt-5-6-sol"
                && !text.contains("promotional pricing is available at least through November 21, 2026.")
            {
                return Err(PyErr::value("OpenAI Sol promotional pricing period changed"));
            }
        } else if dependency.id == "anthropic-context-conditions" {
            let supported = exact_text(&CLAUDE_SUPPORTED, text, "Claude 1M model set")?;
            if !supported.contains("Claude Mythos 5.1")
                || !text.contains("For every model with a 1M-token context window, 1M is the default: you don't need a beta header, and long-context requests are billed at standard pricing")
            {
                return Err(PyErr::value("Claude 1M context eligibility or pricing condition changed"));
            }
            let block = exact_text(&CLAUDE_BLOCK, text, "Claude context billing paragraph")?;
            if sha256_hex(block.as_bytes()) != "27bc7fe50db3344cf4797419b832b04fbcae4b958fad2f97c9bef2b5be967375" {
                return Err(PyErr::value("Claude context billing paragraph changed; manual review required"));
            }
        } else if dependency.id == "qwen-billing-conditions" {
            let required = [
                "按百万 token 计费，输入和输出分别计价。",
                "Batch 折扣和缓存折扣不能同时用于同一请求。",
                "输入和输出 token 单价均按实时推理价格的 50% 计费。",
                "该请求的所有 token 均按匹配到的阶梯单价结算。",
            ];
            if required.iter().any(|clause| !text.contains(clause)) {
                return Err(PyErr::value(
                    "Qwen token denominator, request-tier or batch/cache billing conditions changed",
                ));
            }
            let block = exact_lookahead(&QWEN_BLOCK, text, "Qwen text billing paragraph")?;
            if sha256_hex(block.as_bytes()) != "65127220a2104ee7e52a36feed98fbe305c8823a5d250fcced5c23196a428a8b" {
                return Err(PyErr::value(
                    "Qwen text billing paragraph changed; review new exceptions before refreshing",
                ));
            }
        }
        verified.push(pydict! {
            "url" => dependency.url.clone(),
            "modelIds" => dependency.model_ids.clone(),
            "verifiedAt" => response.checked_at.clone(),
            "sha256" => sha256_hex(body),
            "scope" => "Billing conditions fetched and validated with the current price check.",
        });
    }
    Ok((verified, openai_rates))
}

/// New tiers per model identity, in the adapter's order.
type Updates = IndexMap<String, Vec<Dict>>;
type Adapter = fn(&PriceDocument, &Value) -> PyResult<Updates>;

const OPENAI_MODES: [&str; 4] = ["standard", "batch", "flex", "fast"];

fn openai_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    let required = [
        "Prices per 1M tokens.",
        "Regional processing (data residency) endpoints are charged a 10% uplift",
        "Fast mode is unavailable for GPT-6 Astra with EU data residency.",
    ];
    if required.iter().any(|clause| !text.contains(clause)) {
        return Err(PyErr::value("OpenAI billing unit or reviewed regional conditions changed"));
    }
    let header =
        ["Model", "Input", "Cached input", "Cache writes", "Output", "Input", "Cached input", "Cache writes", "Output"];
    let mut tables: IndexMap<&str, &Table> = IndexMap::new();
    for (table, mode) in doc.tables.iter().zip(&doc.table_tiers) {
        let Some(mode) = mode.as_str().filter(|mode| OPENAI_MODES.contains(mode)) else {
            continue;
        };
        if table.len() > 1 && table[1] == header {
            if tables.contains_key(mode) {
                return Err(PyErr::value("Duplicate OpenAI service tier"));
            }
            if table[0] != ["", "Short context", "Long context"] {
                return Err(PyErr::value("OpenAI context column labels changed"));
            }
            tables.insert(mode, table);
        }
    }
    let by_mode = OPENAI_MODES
        .iter()
        .map(|mode| tables.get(mode).copied())
        .collect::<Option<Vec<_>>>()
        .filter(|_| tables.len() == OPENAI_MODES.len())
        .ok_or_else(|| PyErr::value("OpenAI requires all four labeled service tiers"))?;
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        let Some(model) = model_id.as_str() else {
            return Err(missing_row(&py_str(model_id)));
        };
        let api_id = match model {
            "gpt-5-6-sol" => "gpt-5.6-sol",
            "gpt-5-6-terra" => "gpt-5.6-terra",
            "gpt-5-6-luna" => "gpt-5.6-luna",
            other => other,
        };
        let mut tiers = Vec::new();
        let baseline = moneys(&unique_row(by_mode[0], api_id, 9)?[1..5])?;
        let mut agrees = false;
        if let Some(supporting) = doc.condition_rates.get(model) {
            agrees = true;
            for (index, value) in supporting.iter().enumerate() {
                let Some(value) = value else {
                    continue;
                };
                let reference =
                    *baseline.get(index).ok_or_else(|| PyErr::new(Exc::IndexError, "list index out of range"))?;
                if !isclose_rates(Some(*value), reference)? {
                    agrees = false;
                    break;
                }
            }
        }
        if !agrees {
            return Err(PyErr::value("OpenAI pricing page and model-document rates disagree"));
        }
        for (mode, table) in OPENAI_MODES.iter().zip(&by_mode) {
            let row = unique_row(table.iter(), api_id, 9)?;
            for (context, offset) in [("short", 1), ("long", 5)] {
                let rates = moneys(&row[offset..offset + 4])?;
                let contradicts = || PyErr::value("OpenAI cache-write rate contradicts the validated billing rule");
                let (Some(inp), Some(cache), Some(write), Some(out)) = (rates[0], rates[1], rates[2], rates[3]) else {
                    return Err(contradicts());
                };
                if !isclose(write, inp * 1.25) {
                    return Err(contradicts());
                }
                if context == "long"
                    && (!isclose(inp, times(money(&row[1])?, 2.0, "int")?)
                        || !isclose(out, times(money(&row[4])?, 1.5, "float")?))
                {
                    return Err(PyErr::value("OpenAI long-context rates contradict the validated billing rule"));
                }
                let mut condition = String::from(
                    "Direct API; short context up to 272K input tokens, long context above 272K. Regional processing adds 10%; GPT-6 Astra Fast mode is unavailable with EU data residency. Tool charges are separate.",
                );
                if model == "gpt-5-6-sol" {
                    condition.push_str(" Sol promotional rates are available at least through November 21, 2026.");
                }
                tiers.push(tier(
                    format!("{mode}-{context}"),
                    format!("{} \u{b7} {context} context", text::title(mode)),
                    Value::Float(inp),
                    Value::Float(cache),
                    Value::Float(out),
                    condition,
                    vec![
                        ("cacheWrite", Value::Float(write)),
                        ("serviceTier", Value::from(*mode)),
                        ("context", Value::from(context)),
                    ],
                ));
            }
        }
        updates.insert(model.to_owned(), tiers);
    }
    Ok(updates)
}

fn anthropic_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    if !text.contains("All prices are in USD.") || !text.contains("MTok = Million tokens.") {
        return Err(PyErr::value("Anthropic currency or token denominator changed"));
    }
    let table = unique_table(
        doc,
        &[
            "Model",
            "Base input tokens",
            "5m cache writes",
            "1h cache writes",
            "Cache hits and refreshes",
            "Output tokens",
        ],
    )?;
    let batch = unique_table(doc, &["Model", "Batch input", "Batch output"])?;
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        let model = model_id.as_str().unwrap_or_default();
        let label = match model_id.as_str() {
            Some("claude-fable-5-1") => "Claude Fable 5.1",
            Some("claude-mythos-5-1") => "Claude Mythos 5.1 ( limited availability )",
            Some("claude-fable-5") => "Claude Fable 5",
            Some("claude-mythos-5") => "Claude Mythos 5 ( limited availability )",
            Some("claude-opus-5") => "Claude Opus 5",
            Some("claude-opus-4-8") => "Claude Opus 4.8",
            Some("claude-opus-4-7") => "Claude Opus 4.7",
            Some("claude-sonnet-5") => "Claude Sonnet 5",
            Some("claude-haiku-4-5") => "Claude Haiku 4.5",
            _ => return Err(PyErr::value("Unreviewed Anthropic model mapping")),
        };
        let row = unique_row(table, label, 6)?;
        let rates = moneys(&row[1..])?;
        let (inp, write5, write1, cache, out) = (rates[0], rates[1], rates[2], rates[3], rates[4]);
        let batch_row = unique_row(batch, label, 3)?;
        let mut condition = String::from(
            "Direct Claude API. Cache writes are separate from cache reads. Context limits depend on the model. Mythos requires limited-availability access. Tool charges are separate.",
        );
        if matches!(model, "claude-fable-5-1" | "claude-mythos-5-1") {
            condition.push_str(" Fable/Mythos 5.1 support 1M context at standard rates.");
        }
        let standard = tier(
            "standard",
            "Standard",
            rate(inp),
            rate(cache),
            rate(out),
            condition,
            vec![("cacheWrite5m", rate(write5)), ("cacheWrite1h", rate(write1))],
        );
        let batched = tier(
            "batch",
            "Batch",
            rate(money(&batch_row[1])?),
            Value::Null,
            rate(money(&batch_row[2])?),
            "Asynchronous Batch API. This table does not state a cached-input rate for this tier.",
            vec![],
        );
        updates.insert(model.to_owned(), vec![standard, batched]);
    }
    Ok(updates)
}

fn deepseek_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let ids = iterate(model_ids)?;
    if ids.iter().any(|id| !matches!(id.as_str(), Some("deepseek-v4-1-flash" | "deepseek-v4-pro-0813"))) {
        return Err(PyErr::value("Unreviewed DeepSeek identity mapping"));
    }
    let table = unique_table(doc, &["MODEL", "deepseek-flash", "deepseek-v4-pro"])?;
    if unique_row(table, "MODEL VERSION", 3)?[1..] != ["DeepSeek-V4.1-Flash", "DeepSeek-V4-Pro-0813"] {
        return Err(PyErr::value("DeepSeek API alias points to a different checkpoint; review required"));
    }
    let reviewed = [
        "Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday (all other hours are off-peak).",
        "Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays. All other hours are off-peak, including weekends and Chinese public holidays in full.",
    ];
    let schedules = findall(&DEEPSEEK_SCHEDULE, doc.text());
    let condition = match schedules.as_slice() {
        [only] if reviewed.contains(&only[0].as_str()) => only[0].clone(),
        _ => return Err(PyErr::value("DeepSeek peak-hour billing conditions changed")),
    };
    let relevant: Vec<&Vec<String>> = table.iter().filter(|row| row.iter().any(|cell| cell.starts_with('$'))).collect();
    let labels: [&[&str]; 6] = [
        &["PRICING", "1M INPUT TOKENS (CACHE HIT)", "OFF-PEAK"],
        &["PEAK"],
        &["1M INPUT TOKENS (CACHE MISS)", "OFF-PEAK"],
        &["PEAK"],
        &["1M OUTPUT TOKENS", "OFF-PEAK"],
        &["PEAK"],
    ];
    if relevant.len() != 6
        || relevant.iter().zip(labels).any(|(row, label)| row[..row.len().saturating_sub(2)] != *label)
    {
        return Err(PyErr::value("DeepSeek billing matrix layout changed"));
    }
    let mut updates = Updates::new();
    for model_id in ids.iter() {
        let model = model_id.as_str().unwrap_or_default();
        let back = if model == "deepseek-v4-1-flash" { 2 } else { 1 };
        let values = relevant
            .iter()
            .map(|row| {
                let cell = row
                    .len()
                    .checked_sub(back)
                    .and_then(|index| row.get(index))
                    .ok_or_else(|| PyErr::new(Exc::IndexError, "list index out of range"))?;
                money(cell)
            })
            .collect::<PyResult<Vec<_>>>()?;
        let (cache_off, cache_peak, input_off, input_peak, output_off, output_peak) =
            (values[0], values[1], values[2], values[3], values[4], values[5]);
        updates.insert(
            model.to_owned(),
            vec![
                tier(
                    "peak",
                    "Peak \u{b7} weekday UTC windows",
                    rate(input_peak),
                    rate(cache_peak),
                    rate(output_peak),
                    condition.clone(),
                    vec![],
                ),
                tier(
                    "off-peak",
                    "Off-peak",
                    rate(input_off),
                    rate(cache_off),
                    rate(output_off),
                    condition.clone(),
                    vec![],
                ),
            ],
        );
    }
    Ok(updates)
}

fn zai_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    if !text.contains("All prices are in USD.") || !text.contains("Prices per 1M tokens.") {
        return Err(PyErr::value("Z.ai currency or token denominator changed"));
    }
    let header = ["Model", "Input", "Cached Input", "Cached Input Storage", "Output"];
    let rows: Vec<&Vec<String>> = tables_with(doc, &header).flat_map(|table| &table[1..]).collect();
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        let label = match model_id.as_str() {
            Some("glm-5-3") => "GLM-5.3",
            Some("glm-5-3-flash") => "GLM-5.3-Flash",
            Some("glm-5-2") => "GLM-5.2",
            Some("glm-5-1") => "GLM-5.1",
            _ => return Err(PyErr::value("Unreviewed Z.ai model mapping")),
        };
        let row = unique_row(rows.iter().copied(), label, 5)?;
        let (inp, cache, out) = (money(&row[1])?, money(&row[2])?, money(&row[4])?);
        let condition = format!("Direct Z.ai API; cached input storage: {}. Tool charges are separate.", row[3]);
        updates.insert(
            model_id.as_str().unwrap_or_default().to_owned(),
            vec![tier("standard", "Standard", rate(inp), rate(cache), rate(out), condition, vec![])],
        );
    }
    Ok(updates)
}

fn narrative_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        match model_id.as_str() {
            Some(model @ "kimi-k3") => {
                let values = exact_match(&KIMI, text, "Kimi K3")?;
                if !text.contains("Kimi K3") {
                    return Err(PyErr::value("Kimi identity missing"));
                }
                let (cache, inp, out) = (decimal(&values[0])?, decimal(&values[1])?, decimal(&values[2])?);
                updates.insert(
                    model.to_owned(),
                    vec![tier(
                        "standard",
                        "Standard",
                        Value::Float(inp),
                        Value::Float(cache),
                        Value::Float(out),
                        "Direct Kimi API; cache-hit input and cache-miss input billed separately. No assumed cache-hit rate is used.",
                        vec![],
                    )],
                );
            }
            Some(model @ "hy4-preview") => {
                let values = exact_match(&HY4, text, "Tencent Hy4")?;
                if !text.contains("Hy4 preview") {
                    return Err(PyErr::value("Tencent Hy4 identity missing"));
                }
                let (inp, out, cache) = (decimal(&values[0])?, decimal(&values[1])?, decimal(&values[2])?);
                updates.insert(
                    model.to_owned(),
                    vec![tier(
                        "standard",
                        "Standard",
                        Value::Float(inp),
                        Value::Float(cache),
                        Value::Float(out),
                        "Official Tencent release lists USD API rates. Temporary free access in WorkBuddy/CodeBuddy is separate from API billing.",
                        vec![],
                    )],
                );
            }
            Some(model @ "grok-4-6") => {
                let values = exact_match(&GROK, text, "Grok 4.6")?;
                if !text.contains("Grok 4.6") {
                    return Err(PyErr::value("Grok identity missing"));
                }
                let (inp, out) = (decimal(&values[0])?, decimal(&values[1])?);
                updates.insert(
                    model.to_owned(),
                    vec![
                        tier(
                            "standard",
                            "Standard",
                            Value::Float(inp),
                            Value::Null,
                            Value::Float(out),
                            "Release-page starting rates. Cached-input price is not stated here; partner pricing excluded.",
                            vec![],
                        ),
                        tier(
                            "fast",
                            "Fast variant",
                            Value::Float(inp * 2.0),
                            Value::Null,
                            Value::Float(out * 2.0),
                            "Official release states the Fast variant is twice the standard price; rates explicitly derived as 2 \u{d7} standard.",
                            vec![],
                        ),
                    ],
                );
            }
            _ => return Err(PyErr::value("Unreviewed narrative pricing model")),
        }
    }
    Ok(updates)
}

fn qwen_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let unreviewed = || PyErr::value("Unreviewed Qwen pricing identity");
    if model_ids.py_len() != Some(1) {
        return Err(unreviewed());
    }
    let first = first_item(model_ids)?;
    let model = match first.as_str() {
        Some(model @ ("qwen3-8-max-0902" | "qwen3-8-flash")) => model,
        _ => return Err(unreviewed()),
    };
    let api_id = if model == "qwen3-8-max-0902" { "qwen3.8-max-0902" } else { "qwen3.8-flash" };
    let text = doc.text();
    if !text.contains(api_id) {
        return Err(PyErr::value("Exact Qwen pricing snapshot identity missing"));
    }
    let section = exact_text(&QWEN_SECTION, text, "Qwen token section")?;
    let remainder = QWEN_RATES.replace_all(&section, "");
    let remainder = QWEN_BATCH_CHAT.replace_all(&remainder, "");
    if !text::strip(&remainder).is_empty() {
        return Err(PyErr::value("New or changed Qwen billing caveat, tier or promotion end date requires review"));
    }
    let rate_of = |label: &str| -> PyResult<f64> {
        let re = py_regex(&format!(r"{} ¥ (\d+(?:\.\d+)?) /M tokens", regex::escape(label)));
        decimal(&exact_text(&re, &section, label)?)
    };
    let (inp, out, cache) = (rate_of("输入")?, rate_of("输出")?, rate_of("输入（缓存命中）")?);
    let (write, explicit) = (rate_of("显式缓存创建")?, rate_of("显式缓存命中")?);
    let mut tiers = vec![
        cny(tier(
            "standard",
            "Standard \u{b7} CNY",
            Value::Float(inp),
            Value::Float(cache),
            Value::Float(out),
            "Official model-specific RMB rates. No USD conversion. Implicit and explicit caching are separate; tools may add charges.",
            vec![("cacheWrite", Value::Float(write))],
        )),
        cny(tier(
            "explicit-cache",
            "Explicit cache \u{b7} CNY",
            Value::Float(inp),
            Value::Float(explicit),
            Value::Float(out),
            "Explicit cache-hit rate; cache creation is charged separately.",
            vec![("cacheWrite", Value::Float(write))],
        )),
    ];
    if model == "qwen3-8-flash" {
        let (file_input, file_output) = (rate_of("输入（Batch File）")?, rate_of("输出（Batch File）")?);
        tiers.push(cny(tier(
            "batch-file",
            "Batch File \u{b7} CNY",
            Value::Float(file_input),
            Value::Null,
            Value::Float(file_output),
            "Published Batch File pricing. Batch and cache discounts cannot be combined.",
            vec![],
        )));
        let chat_input = exact_match(&QWEN_CHAT_INPUT, &section, "Qwen Batch Chat input")?;
        let chat_output = exact_match(&QWEN_CHAT_OUTPUT, &section, "Qwen Batch Chat output")?;
        let (inp_old, inp_new) = (decimal(&chat_input[0])?, decimal(&chat_input[1])?);
        let (out_old, out_new) = (decimal(&chat_output[0])?, decimal(&chat_output[1])?);
        if inp_new != inp_old / 2.0 || out_new != out_old / 2.0 {
            return Err(PyErr::value("Qwen promotion label contradicts rates"));
        }
        tiers.push(cny(tier(
            "batch-chat",
            "Batch Chat \u{b7} promotional CNY",
            Value::Float(inp_new),
            Value::Null,
            Value::Float(out_new),
            "Limited-time 50% discount shown on the official model page; no end date published. Batch and cache discounts cannot be combined.",
            vec![],
        )));
    }
    Ok(Updates::from([(model.to_owned(), tiers)]))
}

fn minimax_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    if !doc.text().contains("Pricing is 1.5x standard.") {
        return Err(PyErr::value("MiniMax Priority conditions changed"));
    }
    let header = ["Model", "Input", "Output", "Prompt caching Read"];
    let tables: Vec<&Table> = tables_with(doc, &header).collect();
    if tables.len() != 2 {
        return Err(PyErr::value("MiniMax Standard/Priority table layout changed"));
    }
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        match model_id.as_str() {
            Some(model @ "minimax-m3") => {
                let mut tiers = Vec::new();
                let mut rates = Vec::new();
                for (mode, table) in ["standard", "priority"].into_iter().zip(&tables) {
                    if table.len() != 3
                        || table[1..].iter().any(|row| row.len() != 4 || !row[0].starts_with("MiniMax-M3 "))
                    {
                        return Err(PyErr::value("MiniMax M3 identity or context table changed"));
                    }
                    for (context, row) in ["short", "long"].into_iter().zip(&table[1..]) {
                        let expected =
                            if context == "short" { "\u{2264} 512k input tokens" } else { "> 512k input tokens" };
                        if !row[0].contains(expected) || !row[0].contains("Permanent 50% off") {
                            return Err(PyErr::value("MiniMax M3 context/promotion conditions changed"));
                        }
                        let values = moneys(&row[1..])?;
                        let (inp, out, cache) = (values[0], values[1], values[2]);
                        let bound = if context == "short" { "\u{2264}" } else { ">" };
                        tiers.push(tier(
                            format!("{mode}-{context}"),
                            format!("{} \u{b7} {bound}512K input", text::title(mode)),
                            rate(inp),
                            rate(cache),
                            rate(out),
                            "Published permanent 50% discount; source labels distinguish \u{2264}512K and >512K input-token request tiers. Priority is 1.5\u{d7} Standard. Cache-write rate for M3 is not published.",
                            vec![],
                        ));
                        rates.push([inp, cache, out]);
                    }
                }
                for (regular, priority) in rates[..2].iter().zip(&rates[2..]) {
                    for (regular, priority) in regular.iter().zip(priority) {
                        let scaled = times(*regular, 1.5, "float")?;
                        if !isclose_rates(*priority, Some(scaled))? {
                            return Err(PyErr::value("MiniMax Priority ratio contradicts table"));
                        }
                    }
                }
                updates.insert(model.to_owned(), tiers);
            }
            Some(model @ "minimax-m2-7") => {
                let header = ["Model", "Input", "Output", "Prompt caching Read", "Prompt caching Write"];
                let rows: Vec<&Vec<String>> = tables_with(doc, &header).flat_map(|table| &table[1..]).collect();
                let row = unique_row(rows.iter().copied(), "MiniMax-M2.7", 5)?;
                let values = moneys(&row[1..])?;
                let (inp, out, cache, write) = (values[0], values[1], values[2], values[3]);
                updates.insert(
                    model.to_owned(),
                    vec![tier(
                        "standard",
                        "Standard",
                        rate(inp),
                        rate(cache),
                        rate(out),
                        "Direct MiniMax API. Cache-write price is separate.",
                        vec![("cacheWrite", rate(write))],
                    )],
                );
            }
            _ => return Err(PyErr::value("Unreviewed MiniMax identity")),
        }
    }
    Ok(updates)
}

fn xiaomi_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    if !text.contains("Billing Unit: China\u{ff1a}RMB / M tokens; Overseas: dollar / M tokens") {
        return Err(PyErr::value("Xiaomi billing currency or denominator changed"));
    }
    let cache_condition = exact_text(&XIAOMI_CACHE, text, "Xiaomi cache-write condition")?;
    if cache_condition != "Limited-time Free" {
        return Err(PyErr::value("Xiaomi cache-write promotion changed"));
    }
    let header = ["MiMo-V2.5 Series", "Input (Cache Hit)", "Input (Cache Miss)", "Output"];
    let tables: Vec<&Table> = tables_with(doc, &header).collect();
    if tables.len() != 2 {
        return Err(PyErr::value("Xiaomi regional price tables changed"));
    }
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        let api_id = match model_id.as_str() {
            Some("mimo-v2-5-pro") => "mimo-v2.5-pro",
            Some("mimo-v2-5") => "mimo-v2.5",
            _ => return Err(PyErr::value("Unreviewed Xiaomi identity")),
        };
        let china = unique_row(tables[0], api_id, 4)?;
        let overseas = unique_row(tables[1], api_id, 4)?;
        let values = moneys(&overseas[1..])?;
        let (cache, inp, out) = (values[0], values[1], values[2]);
        let yuan = china[1..]
            .iter()
            .map(|cell| decimal(&exact_text(&XIAOMI_CNY, cell, "Xiaomi CNY rate")?))
            .collect::<PyResult<Vec<_>>>()?;
        let (china_cache, china_input, china_output) = (yuan[0], yuan[1], yuan[2]);
        updates.insert(
            model_id.as_str().unwrap_or_default().to_owned(),
            vec![
                tier(
                    "overseas",
                    "Overseas USD token rates",
                    rate(inp),
                    rate(cache),
                    rate(out),
                    "USD token table on the official English pricing page; cache-hit and miss input rates are separate. Region-specific RMB table is a distinct tier. Cache writes are currently described as Limited-time Free.",
                    vec![],
                ),
                cny(tier(
                    "china",
                    "China RMB token rates",
                    Value::Float(china_input),
                    Value::Float(china_cache),
                    Value::Float(china_output),
                    "Official RMB table; no FX conversion.",
                    vec![],
                )),
            ],
        );
    }
    Ok(updates)
}

fn tinker_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    if !text.contains("All prices are per million tokens.") || !text.contains("Serverless Inference (Beta)") {
        return Err(PyErr::value("Tinker billing denominator or service status changed"));
    }
    let table = unique_table(doc, &["Model", "Tinker ID", "Context", "Prefill (Input)", "Sample (Output)"])?;
    let mut updates = Updates::new();
    for model_id in iterate(model_ids)?.iter() {
        let label = match model_id.as_str() {
            Some("inkling-small") => "Inkling-Small",
            Some("inkling") => "Inkling",
            _ => return Err(PyErr::value("Unreviewed Tinker identity")),
        };
        let row = unique_row(table, label, 5)?;
        if row[1] != format!("thinkingmachines/{label}:peft:262144:sampling-nvfp4") || row[2] != "256K" {
            return Err(PyErr::value("Tinker serving configuration changed"));
        }
        let values = exact_match(&TINKER_INPUT, &row[3], "Tinker input/cache")?;
        let (inp, cache) = (decimal(&values[0])?, decimal(&values[1])?);
        let out = money(&row[4])?;
        updates.insert(
            model_id.as_str().unwrap_or_default().to_owned(),
            vec![tier(
                "serverless-beta",
                "Serverless inference \u{b7} beta",
                Value::Float(inp),
                Value::Float(cache),
                rate(out),
                "Tinker Serverless Inference (Beta), 256K context, sampling-nvfp4 service. Training prefill/sample/train prices are separate; provider does not recommend intensive production use during beta.",
                vec![],
            )],
        );
    }
    Ok(updates)
}

/// `checked_at[:10] >= '2027-01-01'` for the value the source supplied.
fn checked_in_2027(checked_at: &Value) -> PyResult<bool> {
    match checked_at {
        Value::Str(s) => Ok(text::prefix_chars(s, 10) >= "2027-01-01"),
        Value::List(_) => Err(PyErr::type_error("'>=' not supported between instances of 'list' and 'str'")),
        Value::Dict(_) => Err(PyErr::new(Exc::KeyError, "slice(None, 10, None)")),
        other => Err(PyErr::type_error(format!("'{}' object is not subscriptable", other.type_name()))),
    }
}

const GEMINI_MODES: [&str; 4] = ["standard", "batch", "flex", "priority"];

fn google_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    if *model_ids != pylist!["gemini-3-8-flash"] {
        return Err(PyErr::value("Unreviewed Gemini pricing identity"));
    }
    let mut tables: IndexMap<&str, &Table> = IndexMap::new();
    for (table, heading) in doc.tables.iter().zip(&doc.table_headings) {
        let is = |level: usize, expected: &str| heading[level].as_ref().and_then(Option::as_deref) == Some(expected);
        let mode = heading[2].as_ref().and_then(Option::as_deref).filter(|mode| GEMINI_MODES.contains(mode));
        if let (true, Some(mode)) = (is(1, "gemini-3.8-flash"), mode) {
            if tables.contains_key(mode) {
                return Err(PyErr::value("Gemini mode, currency or denominator changed"));
            }
            let header = table.first().ok_or_else(|| PyErr::new(Exc::IndexError, "list index out of range"))?;
            if *header != ["", "Free Tier", "Paid Tier, per 1M tokens in USD"] {
                return Err(PyErr::value("Gemini mode, currency or denominator changed"));
            }
            tables.insert(mode, table);
        }
    }
    let by_mode = GEMINI_MODES
        .iter()
        .map(|mode| tables.get(mode).copied())
        .collect::<Option<Vec<_>>>()
        .filter(|_| tables.len() == GEMINI_MODES.len())
        .ok_or_else(|| PyErr::value("Gemini requires all four exact mode tables"))?;
    let mut tiers = Vec::new();
    for (mode, table) in GEMINI_MODES.iter().zip(by_mode) {
        let inp = exact_match(&GEMINI_RATE, &unique_row(table, "Input price", 3)?[2], "Gemini input")?;
        let out = exact_match(
            &GEMINI_RATE,
            &unique_row(table, "Output price (including thinking tokens)", 3)?[2],
            "Gemini output",
        )?;
        let cache = exact_match(&GEMINI_CACHE, &unique_row(table, "Context caching price", 3)?[2], "Gemini cache")?;
        for (year, index) in [(2026, 0), (2027, 1)] {
            let storage = decimal(&cache[index + 2])?;
            let period = if year == 2026 { "through 2026-12-31" } else { "from 2027-01-01" };
            let note = format!(
                "Paid Gemini API; {period}. Cache storage costs ${} per 1M tokens/hour; tools and grounding add separate charges.",
                float_g(storage)
            );
            let date = if year == 2026 {
                ("effectiveThrough", Value::from("2026-12-31"))
            } else {
                ("effectiveFrom", Value::from("2027-01-01"))
            };
            tiers.push(tier(
                format!("{mode}-{year}"),
                format!("{} \u{b7} {period}", text::title(mode)),
                Value::Float(decimal(&inp[index])?),
                Value::Float(decimal(&cache[index])?),
                Value::Float(decimal(&out[index])?),
                note,
                vec![("cacheStoragePerMTokenHour", Value::Float(storage)), date],
            ));
        }
    }
    if checked_in_2027(&doc.checked_at)? {
        tiers.swap(0, 1);
    }
    Ok(Updates::from([("gemini-3-8-flash".to_owned(), tiers)]))
}

/// `isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0`
/// inverted: a non-negative finite number. A huge integer raises `OverflowError` in
/// `math.isfinite`, as in Python.
fn valid_amount(value: &Value) -> PyResult<bool> {
    Ok(match value {
        Value::Int(i) => *i >= 0,
        Value::BigInt(digits) => {
            int_to_float(digits)?;
            !digits.starts_with('-')
        }
        Value::Float(f) => f.is_finite() && *f >= 0.0,
        _ => false,
    })
}

fn mistral_prices(doc: &PriceDocument, model_ids: &Value) -> PyResult<Updates> {
    let text = doc.text();
    if *model_ids != pylist!["mistral-medium-3-5"]
        || !text.contains("Mistral Medium 3.5")
        || !text.contains("Price USD EUR")
    {
        return Err(PyErr::value("Unreviewed Mistral identity"));
    }
    let mut found: Vec<Dict> = Vec::new();
    for caps in MISTRAL_PUSH.captures_iter(&doc.raw_html) {
        // A chunk starts with `[`, so whatever decodes is a list.
        let payload = match json::loads_within(&caps[1], JSON_DEPTH) {
            Ok(Value::List(items)) => items.into_iter().nth(1),
            Ok(_) => None,
            Err(error) if error.kind == JsonErrorKind::Recursion => return Err(error.into()),
            Err(_) => None,
        };
        let Some(Value::Str(payload)) = payload else {
            continue;
        };
        for (start, key) in payload.match_indices("\"pricing\":") {
            let (value, end) = match json::raw_decode_within(&payload, start + key.len(), JSON_DEPTH) {
                Ok(decoded) => decoded,
                Err(error) if error.kind == JsonErrorKind::Recursion => return Err(error.into()),
                Err(_) => continue,
            };
            let Value::Dict(value) = value else {
                continue;
            };
            if !payload[end..].starts_with(",\"isRetired\":false") {
                return Err(PyErr::value("Mistral model retirement status changed"));
            }
            found.push(value);
        }
    }
    if found.len() != 1 {
        return Err(PyErr::value("Mistral structured pricing missing or ambiguous"));
    }
    let value = &found[0];
    if !matches!(value.get("free"), Some(Value::Bool(false))) || value.get("type") != Some(&Value::from("custom")) {
        return Err(PyErr::value("Mistral billing method changed"));
    }
    let mut prices = Vec::new();
    for key in ["input", "output"] {
        let changed = || PyErr::value("Mistral billing tier or denominator changed");
        let Some(Value::List(rows)) = value.get(key) else {
            return Err(changed());
        };
        if rows.len() != 1 || dict_get(&rows[0], "denominator")? != Some(&Value::from("/M Tokens")) {
            return Err(changed());
        }
        let amount = dict_get(&rows[0], "price")?.cloned().unwrap_or(Value::Null);
        if matches!(amount, Value::Bool(_)) || !valid_amount(&amount)? {
            return Err(PyErr::value("Invalid Mistral price"));
        }
        prices.push(amount);
    }
    let output = prices.pop().unwrap_or(Value::Null);
    let input = prices.pop().unwrap_or(Value::Null);
    Ok(Updates::from([(
        "mistral-medium-3-5".to_owned(),
        vec![tier(
            "standard",
            "Standard",
            input,
            Value::Null,
            output,
            "La Plateforme USD pricing. Cached-input rate is not stated on the reviewed model page; EUR tab is not converted.",
            vec![],
        )],
    )]))
}

fn adapter(id: &str) -> Option<Adapter> {
    Some(match id {
        "openai-api-pricing" => openai_prices,
        "anthropic-api-pricing" => anthropic_prices,
        "deepseek-api-pricing" => deepseek_prices,
        "zai-api-pricing" => zai_prices,
        "moonshot-api-pricing" | "spacexai-api-pricing" | "tencent-api-pricing" => narrative_prices,
        "qwen-api-pricing" | "qwen-flash-api-pricing" => qwen_prices,
        "minimax-api-pricing" => minimax_prices,
        "xiaomi-api-pricing" => xiaomi_prices,
        "tinker-api-pricing" => tinker_prices,
        "google-api-pricing" => google_prices,
        "mistral-api-pricing" => mistral_prices,
        _ => return None,
    })
}

/// `freshness` of a row confirmed by this check.
fn fresh(checked_at: &Value) -> Value {
    pydict! { "status" => "fresh", "checkedAt" => checked_at.clone(), "lastSuccessAt" => checked_at.clone() }
}

/// The ledger's model rows, mutable, when it holds a list of them.
fn rows_mut(ledger: &mut Value) -> Option<&mut Vec<Value>> {
    ledger.as_dict_mut()?.get_mut("models")?.as_list_mut()
}

fn set_checked(ledger: &mut Value, checked_at: &Value) {
    if let Some(ledger) = ledger.as_dict_mut() {
        ledger.insert("lastCheckedAt".into(), checked_at.clone());
    }
}

/// A byte-identical reviewed document confirms manually extracted rates and known
/// absence; any changed document requires a fresh human review.
fn confirm_reviewed_snapshot(source: &Value, previous: &Value, digest: &str, checked_at: &Value) -> PyResult<Value> {
    if dict_get(source, "expectedSha256")?.cloned().unwrap_or(Value::Null) != Value::from(digest) {
        return Err(PyErr::value(
            "Official pricing document changed; no reviewed adapter for this source. Manual price review required",
        ));
    }
    let mut ledger = previous.clone();
    let mut matched = Vec::new();
    for (index, row) in iterate(&get_or(&ledger, "models", pylist![])?)?.iter().enumerate() {
        if contains(&get_or(source, "modelIds", pylist![])?, item(row, "modelId")?)? {
            matched.push(index);
        }
    }
    let mismatch = || PyErr::value("Reviewed price evidence does not match this exact source document");
    if matched.is_empty() {
        return Err(mismatch());
    }
    let rows = rows_mut(&mut ledger).ok_or_else(mismatch)?;
    for &index in &matched {
        let row = &rows[index];
        if dict_get(row, "sha256")?.cloned().unwrap_or(Value::Null) != Value::from(digest)
            || dict_get(row, "sourceUrl")?.cloned().unwrap_or(Value::Null) != *item(source, "url")?
            || *item(row, "provider")? != *item(source, "provider")?
        {
            return Err(mismatch());
        }
    }
    for &index in &matched {
        if let Some(row) = rows[index].as_dict_mut() {
            row.insert("verifiedAt".into(), checked_at.clone());
            row.insert("stale".into(), Value::Bool(false));
            row.insert("verificationMethod".into(), Value::from("reviewed-snapshot-sha256"));
            row.insert("freshness".into(), fresh(checked_at));
        }
    }
    set_checked(&mut ledger, checked_at);
    Ok(ledger)
}

const MONETARY_KEYS: [&str; 7] =
    ["input", "cachedInput", "output", "cacheWrite", "cacheWrite5m", "cacheWrite1h", "cacheStoragePerMTokenHour"];

/// Return a new ledger; failure never modifies `previous` or trusts partial rows.
///
/// `documents` are the supplementary billing-condition pages fetched with this check,
/// keyed by URL. The check time is the source's `checkedAt`, or now.
pub fn parse_prices(
    source: &Value,
    body: &[u8],
    content_type: &str,
    previous: &Value,
    documents: Option<&ConditionDocuments>,
) -> PyResult<Value> {
    if body.is_empty() || body.len() > MAX_PRICING_BYTES {
        return Err(PyErr::value("Invalid or oversized pricing document"));
    }
    if !text::lower(content_type).contains("html") {
        return Err(PyErr::value("Unsupported pricing document content type"));
    }
    let digest = sha256_hex(body);
    let checked_at = match dict_get(source, "checkedAt")? {
        Some(value) if value.truthy() => value.clone(),
        _ => Value::Str(DateTime::now_utc().isoformat()),
    };
    let (verified_conditions, condition_rates) = validate_condition_documents(source, documents, &checked_at)?;
    let id = dict_get(source, "id")?;
    if let Some(id) = id {
        hash_key(id)?;
    }
    let Some(adapt) = id.and_then(Value::as_str).and_then(adapter) else {
        return confirm_reviewed_snapshot(source, previous, &digest, &checked_at);
    };
    let raw_html = json::decode_utf8_strict(body).map_err(|_| PyErr::value("Invalid pricing HTML"))?;
    let fragment = if id.and_then(Value::as_str) == Some("google-api-pricing") {
        // Later unrelated legacy sections contain malformed table markup. Only the exact
        // reviewed model section participates in this adapter.
        Some(exact_lookahead(&GEMINI_SECTION, &raw_html, "Gemini 3.8 Flash section")?)
    } else {
        None
    };
    let mut document = PriceDocument::parse(fragment.as_deref().unwrap_or(&raw_html))
        .map_err(|error| if error.exc == Exc::RecursionError { PyErr::value("Invalid pricing HTML") } else { error })?;
    document.raw_html = raw_html;
    document.checked_at = checked_at.clone();
    document.condition_rates = condition_rates;
    if document.table.is_some() || document.cell.is_some() {
        return Err(PyErr::value("Truncated pricing document"));
    }
    let model_ids = priced_ids(source)?;
    let unique = || PyErr::value("Pricing source requires unique exact model identities");
    if !model_ids.truthy() {
        return Err(unique());
    }
    let count = model_ids
        .py_len()
        .ok_or_else(|| PyErr::type_error(format!("object of type '{}' has no len()", model_ids.type_name())))?;
    let ids = iterate(&model_ids)?;
    let distinct = ids.iter().map(hash_key).collect::<PyResult<HashSet<HashKey>>>()?;
    if count != distinct.len() {
        return Err(unique());
    }
    for model_id in ids.iter() {
        if !contains(&get_or(source, "modelIds", pylist![])?, model_id)? {
            return Err(PyErr::value("Priced identity is not linked to this source"));
        }
    }
    let updates = adapt(&document, &model_ids)?;
    let mut ledger = previous.clone();
    let mut rows: IndexMap<HashKey, usize> = IndexMap::new();
    for (index, row) in iterate(&get_or(&ledger, "models", pylist![])?)?.iter().enumerate() {
        rows.insert(hash_key(item(row, "modelId")?)?, index);
    }
    if updates.keys().any(|model_id| !rows.contains_key(&HashKey::Str(model_id.clone()))) {
        return Err(PyErr::value("Pricing source model absent from reviewed ledger"));
    }
    let models = rows_mut(&mut ledger);
    let Some(models) = models else {
        // Unreachable: every update names a row of a model list.
        return Err(PyErr::value("Pricing source model absent from reviewed ledger"));
    };
    for (model_id, tiers) in &updates {
        if tiers.iter().any(|t| t.get("input").is_none_or(Value::is_null) || t.get("output").is_none_or(Value::is_null))
        {
            return Err(PyErr::value("Published input/output rate disappeared; manual review required"));
        }
        for t in tiers {
            for key in MONETARY_KEYS {
                if let Some(value) = t.get(key).filter(|value| !value.is_null())
                    && (matches!(value, Value::Bool(_)) || !valid_amount(value)?)
                {
                    return Err(PyErr::value("Invalid normalized monetary amount"));
                }
            }
        }
        let index = rows[&HashKey::Str(model_id.clone())];
        let row = &models[index];
        if *item(row, "provider")? != *item(source, "provider")? {
            return Err(PyErr::value("Pricing source provider does not match model"));
        }
        let first = tiers.first().ok_or_else(|| PyErr::new(Exc::IndexError, "list index out of range"))?;
        let headline = ["input", "cachedInput", "output", "currency", "conditions"]
            .map(|key| first.get(key).cloned().ok_or_else(|| PyErr::key(key)))
            .into_iter()
            .collect::<PyResult<Vec<_>>>()?;
        let (url, id) = (item(source, "url")?.clone(), item(source, "id")?.clone());
        let linked = verified_conditions
            .iter()
            .filter_map(|evidence| {
                match contains(item(evidence, "modelIds").unwrap_or(&Value::Null), &Value::from(model_id.as_str())) {
                    Ok(true) => Some(Ok(evidence.clone())),
                    Ok(false) => None,
                    Err(error) => Some(Err(error)),
                }
            })
            .collect::<PyResult<Vec<_>>>()?;
        let Some(row) = models[index].as_dict_mut() else {
            continue;
        };
        for (key, value) in ["input", "cachedInput", "output", "currency", "conditions"].into_iter().zip(headline) {
            row.insert(key.into(), value);
        }
        row.insert("tiers".into(), Value::List(tiers.iter().cloned().map(Value::Dict).collect()));
        row.insert("unit".into(), Value::from("per 1M tokens"));
        row.insert("priceStatus".into(), Value::from("verified"));
        row.insert("verifiedAt".into(), checked_at.clone());
        row.insert("sourceUrl".into(), url);
        row.insert("sourceId".into(), id);
        row.insert("sha256".into(), Value::from(digest.as_str()));
        row.insert("verificationMethod".into(), Value::from("exact-source-adapter"));
        row.insert("adapterVersion".into(), Value::Int(2));
        row.insert("stale".into(), Value::Bool(false));
        row.insert("freshness".into(), fresh(&checked_at));
        if !linked.is_empty() {
            row.insert("conditionsSources".into(), Value::List(linked));
        }
        // Runtime bytes belong to the caller's cache, not the bundled snapshot.
        row.shift_remove("rawPath");
    }
    let linked_ids = get_or(source, "modelIds", pylist![])?;
    for row in models.iter_mut() {
        let model_id = item(row, "modelId")?;
        let updated = model_id.as_str().is_some_and(|id| updates.contains_key(id));
        if contains(&linked_ids, model_id)?
            && !updated
            && dict_get(row, "priceStatus")?.cloned().unwrap_or(Value::Null) != Value::from("verified")
            && let Some(row) = row.as_dict_mut()
        {
            // Source reachability can recover without asserting that a historical
            // checkpoint or a benchmark harness has become a priced API SKU.
            row.insert("stale".into(), Value::Bool(false));
            row.insert(
                "freshness".into(),
                pydict! {
                    "status" => "source-checked",
                    "checkedAt" => checked_at.clone(),
                    "lastSuccessAt" => checked_at.clone(),
                    "scope" => "Source retrieved; exact API price remains unavailable.",
                },
            );
        }
    }
    set_checked(&mut ledger, &checked_at);
    Ok(ledger)
}
