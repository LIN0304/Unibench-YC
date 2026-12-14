//! Official pricing adapters: reviewed snapshots confirm, changed documents fail closed.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use indexmap::IndexMap;
use regex::bytes::Regex;
use unibench::backend::pricing::{ConditionDocument, ConditionDocuments, condition_sources, money, parse_prices};
use unibench::pipeline::sha256_hex;
use unibench::py::json::{self, Value};
use unibench::py::num::format_g;
use unibench::py::{PyErr, PyResult};
use unibench::{pydict, pylist};

const CHECKED: &str = "2026-09-12T12:00:00+00:00";
const ASTRA: &str = "https://developers.openai.com/api/docs/models/gpt-6-astra";

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn load(relative: &str) -> Value {
    json::loads(&std::fs::read_to_string(root().join(relative)).unwrap()).unwrap()
}

fn sources() -> IndexMap<String, Value> {
    let registry = load("data/pricing/sources.json");
    let rows = registry.get("sources").and_then(Value::as_list).unwrap();
    rows.iter().map(|row| (row.get_str("id").unwrap().to_owned(), row.clone())).collect()
}

fn source(id: &str) -> Value {
    sources().swap_remove(id).unwrap()
}

fn ledger() -> Value {
    load("data/pricing/models.json")
}

fn body(id: &str) -> Vec<u8> {
    std::fs::read(root().join(format!("data/pricing/raw/2026-09-12/{id}.html"))).unwrap()
}

/// `dict(source, key=value)`.
fn with(source: &Value, key: &str, value: Value) -> Value {
    let mut copy = source.clone();
    copy.as_dict_mut().unwrap().insert(key.to_owned(), value);
    copy
}

fn condition_docs(source: &Value) -> ConditionDocuments {
    condition_sources(source)
        .unwrap()
        .into_iter()
        .map(|d| {
            let document = ConditionDocument {
                body: body(d.id),
                content_type: "text/html".into(),
                checked_at: CHECKED.into(),
                final_url: d.url.clone(),
            };
            (d.url, document)
        })
        .collect()
}

/// `bytes.replace(old, new)`: every occurrence.
fn replace(haystack: &[u8], old: &[u8], new: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(haystack.len());
    let mut rest = haystack;
    while let Some(at) = rest.windows(old.len()).position(|window| window == old) {
        out.extend_from_slice(&rest[..at]);
        out.extend_from_slice(new);
        rest = &rest[at + old.len()..];
    }
    out.extend_from_slice(rest);
    out
}

/// `replace` that must change the bytes, so a stale fixture cannot pass silently.
fn changed(haystack: &[u8], old: &[u8], new: &[u8]) -> Vec<u8> {
    let result = replace(haystack, old, new);
    assert_ne!(result, haystack, "fixture mutation {:?} did not change bytes", String::from_utf8_lossy(old));
    result
}

fn run_adapter(
    id: &str,
    content: Option<Vec<u8>>,
    previous: Option<&Value>,
    docs: Option<ConditionDocuments>,
) -> PyResult<Value> {
    let source = with(&source(id), "checkedAt", CHECKED.into());
    let docs = docs.unwrap_or_else(|| condition_docs(&source));
    let ledger = ledger();
    parse_prices(&source, &content.unwrap_or_else(|| body(id)), "text/html", previous.unwrap_or(&ledger), Some(&docs))
}

fn model<'a>(ledger: &'a Value, id: &str) -> &'a Value {
    models(ledger).iter().find(|row| row.get_str("modelId") == Some(id)).unwrap()
}

fn models(ledger: &Value) -> &Vec<Value> {
    ledger.get("models").and_then(Value::as_list).unwrap()
}

fn num(value: &Value) -> f64 {
    value.as_number().unwrap_or_else(|| panic!("not a number: {value:?}"))
}

fn rates(tier: &Value, keys: &[&str]) -> Vec<f64> {
    keys.iter().map(|key| num(tier.get(key).unwrap())).collect()
}

fn tiers(row: &Value) -> &Vec<Value> {
    row.get("tiers").and_then(Value::as_list).unwrap()
}

/// `assertRaisesRegex(ValueError, needle)` for the plain-word patterns these tests use.
#[track_caller]
fn assert_value_error(result: PyResult<Value>, needle: &str) {
    match result {
        Ok(_) => panic!("expected ValueError containing {needle:?}, parsing succeeded"),
        Err(PyErr { exc, msg }) => {
            assert!(exc.is_a(unibench::py::Exc::ValueError), "expected ValueError, got {exc:?}: {msg}");
            assert!(msg.contains(needle), "{needle:?} not in {msg:?}");
        }
    }
}

#[test]
fn entire_catalog_has_explicit_pricing_state_and_source() {
    let ledger = ledger();
    let sources = sources();
    let mut model_ids = BTreeSet::new();
    for entry in std::fs::read_dir(root().join("data/scores")).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|ext| ext == "json") {
            let dataset = json::loads(&std::fs::read_to_string(&path).unwrap()).unwrap();
            for row in dataset.get("models").and_then(Value::as_list).into_iter().flatten() {
                model_ids.insert(row.get_str("id").unwrap().to_owned());
            }
        }
    }
    let rows = models(&ledger);
    let ledger_ids: BTreeSet<_> = rows.iter().map(|row| row.get_str("modelId").unwrap().to_owned()).collect();
    assert_eq!(model_ids, ledger_ids);
    assert_eq!(model_ids.len(), rows.len());
    for row in rows {
        let source = &sources[row.get_str("sourceId").unwrap()];
        let model_id = row.get("modelId").unwrap();
        assert!(source.get("modelIds").and_then(Value::as_list).unwrap().contains(model_id));
        assert_eq!(row.get("sourceUrl"), source.get("url"));
        let digest = sha256_hex(&body(source.get_str("id").unwrap()));
        assert_eq!(row.get_str("sha256"), Some(digest.as_str()));
        assert_eq!(source.get("expectedSha256"), row.get("sha256"));
        if row.get_str("priceStatus") == Some("verified") {
            assert!(!row.get("input").unwrap().is_null());
            assert!(!row.get("output").unwrap().is_null());
            assert!(!tiers(row).is_empty());
        } else {
            for key in ["input", "cachedInput", "output"] {
                assert!(row.get(key).unwrap().is_null(), "{model_id:?} {key}");
            }
        }
        if model_id.as_str().unwrap().contains("-harness-") {
            assert_eq!(row.get_str("pricingReferenceModelId"), Some("deepseek-v4-1-flash"));
            assert!(row.get("input").unwrap().is_null());
        }
    }
}

#[test]
fn every_source_can_confirm_its_complete_reviewed_snapshot() {
    let ledger = ledger();
    let without_conditions = |tiers: &Vec<Value>| -> Vec<Value> {
        tiers
            .iter()
            .map(|tier| {
                let mut tier = tier.clone();
                tier.as_dict_mut().unwrap().shift_remove("conditions");
                tier
            })
            .collect()
    };
    for id in sources().keys() {
        let result = run_adapter(id, None, None, None).unwrap_or_else(|error| panic!("{id}: {error:?}"));
        assert_eq!(models(&result).len(), models(&ledger).len(), "{id}");
        for (before, after) in models(&ledger).iter().zip(models(&result)) {
            for field in ["input", "cachedInput", "output", "priceStatus"] {
                assert_eq!(before.get(field).unwrap(), after.get(field).unwrap(), "{id} {field}");
            }
            assert_eq!(without_conditions(tiers(before)), without_conditions(tiers(after)), "{id}");
        }
    }
    assert_eq!(ledger, self::ledger(), "the reviewed ledger must not change");
}

#[test]
fn actual_openai_price_change_updates_normalized_rates_and_clears_stale() {
    let mut initial = ledger();
    for row in initial.get_mut("models").and_then(Value::as_list_mut).unwrap() {
        if row.get_str("modelId") == Some("gpt-6-astra") {
            row.as_dict_mut().unwrap().insert("stale".into(), true.into());
        }
    }
    let dollars = Regex::new(r"\$([0-9]+(?:\.[0-9]+)?)").unwrap();
    let double_prices = |value: &[u8]| -> Vec<u8> {
        dollars
            .replace_all(value, |caps: &regex::bytes::Captures| {
                let amount: f64 = std::str::from_utf8(&caps[1]).unwrap().parse().unwrap();
                format!("${}", format_g(amount * 2.0, 10, false)).into_bytes()
            })
            .into_owned()
    };
    let doubled = double_prices(&body("openai-api-pricing"));
    let mut docs = condition_docs(&source("openai-api-pricing"));
    for document in docs.values_mut() {
        document.body = double_prices(&document.body);
    }
    let result = run_adapter("openai-api-pricing", Some(doubled.clone()), Some(&initial), Some(docs)).unwrap();
    let updated = model(&result, "gpt-6-astra");
    assert_eq!(num(updated.get("input").unwrap()), 20.0);
    assert_eq!(num(updated.get("output").unwrap()), 100.0);
    assert!(!updated.get("stale").unwrap().truthy());
    assert_eq!(updated.get("freshness").and_then(|f| f.get_str("status")), Some("fresh"));
    assert_eq!(updated.get_str("sha256"), Some(sha256_hex(&doubled).as_str()));
    let row = model(&initial, "gpt-6-astra");
    assert!(row.get("stale").unwrap().truthy());
    assert_eq!(num(row.get("input").unwrap()), 10.0);
}

#[test]
fn deepseek_alias_change_cannot_reprice_old_checkpoint() {
    let content = changed(&body("deepseek-api-pricing"), b"DeepSeek-V4.1-Flash", b"DeepSeek-V4.2-Flash");
    assert_value_error(run_adapter("deepseek-api-pricing", Some(content), None, None), "different checkpoint");
}

#[test]
fn peak_and_off_peak_prices_preserve_billing_schedule() {
    let result = run_adapter("deepseek-api-pricing", None, None, None).unwrap();
    let row = model(&result, "deepseek-v4-1-flash");
    let found: Vec<_> = tiers(row).iter().map(|t| rates(t, &["input", "cachedInput", "output"])).collect();
    assert_eq!(found, [vec![0.3, 0.006, 1.2], vec![0.15, 0.003, 0.6]]);
    assert!(row.get_str("conditions").unwrap().contains("Monday through Friday"));
    let content = changed(&body("deepseek-api-pricing"), b"01:00 - 04:00", b"00:00 - 04:00");
    assert_value_error(run_adapter("deepseek-api-pricing", Some(content), None, None), "billing conditions");
}

#[test]
fn current_deepseek_schedule_preserves_public_holiday_exception_and_rates() {
    let current = root().join("data/pricing/raw/2026-09-20");
    let payload = std::fs::read(current.join("deepseek-api-pricing.html")).unwrap();
    let metadata =
        json::loads(&std::fs::read_to_string(current.join("deepseek-api-pricing.meta.json")).unwrap()).unwrap();
    assert_eq!(Some(sha256_hex(&payload).as_str()), metadata.get_str("sha256"));
    let deepseek = source("deepseek-api-pricing");
    assert_eq!(metadata.get("url"), deepseek.get("url"));
    let retrieved = metadata.get("retrievedAt").unwrap().clone();
    let content_type = metadata.get_str("contentType").unwrap();
    let source = with(&deepseek, "checkedAt", retrieved.clone());
    let ledger = ledger();
    let result = parse_prices(&source, &payload, content_type, &ledger, None).unwrap();
    for (model_id, expected) in [
        ("deepseek-v4-1-flash", [[0.3, 0.006, 1.2], [0.15, 0.003, 0.6]]),
        ("deepseek-v4-pro-0813", [[1.32, 0.044, 3.96], [0.66, 0.022, 1.98]]),
    ] {
        let row = model(&result, model_id);
        let found: Vec<_> = tiers(row).iter().map(|t| rates(t, &["input", "cachedInput", "output"])).collect();
        assert_eq!(found, expected, "{model_id}");
        assert!(row.get_str("conditions").unwrap().contains("excluding Chinese public holidays"));
        assert!(tiers(row).iter().all(|tier| {
            tier.get_str("conditions").unwrap().contains("including weekends and Chinese public holidays in full")
        }));
        assert_eq!(row.get("verifiedAt"), Some(&retrieved));
        assert_eq!(row.get("sha256"), metadata.get("sha256"));
        assert!(!row.get("stale").unwrap().truthy());
    }
    for (old, new) in [
        (&b"excluding Chinese public holidays"[..], &b"including Chinese public holidays"[..]),
        (b"holidays in full.", b"holidays in full. Certain accounts have different hours."),
        (b"half of the peak rates", b"one third of the peak rates"),
    ] {
        let content = changed(&payload, old, new);
        assert_value_error(parse_prices(&source, &content, content_type, &ledger, None), "billing conditions");
    }
}

#[test]
fn changed_denominator_currency_and_region_fail_closed() {
    for (id, old, new) in [
        ("openai-api-pricing", &b"Prices per 1M tokens."[..], &b"Prices per 1K tokens."[..]),
        ("openai-api-pricing", b"10% uplift", b"20% uplift"),
        ("zai-api-pricing", b"All prices are in USD.", b"All prices are in EUR."),
        ("anthropic-api-pricing", b"MTok = Million tokens.", b"MTok = Thousand tokens."),
    ] {
        let content = changed(&body(id), old, new);
        assert_value_error(run_adapter(id, Some(content), None, None), "");
    }
}

#[test]
fn changed_manual_document_requires_review_and_preserves_existing_prices() {
    let id = "meta-model-commercial-status";
    let mut content = body(id);
    content.extend_from_slice(b"<!-- changed -->");
    assert_value_error(run_adapter(id, Some(content), None, None), "Manual price review");
}

#[test]
fn extended_adapters_update_actual_values_from_changed_official_sources() {
    for (id, old, new, model_id, expected) in [
        ("moonshot-api-pricing", &b"$3.00/MTok"[..], &b"$3.50/MTok"[..], "kimi-k3", 3.5),
        ("tencent-api-pricing", b"USD 0.834", b"USD 0.900", "hy4-preview", 0.9),
        ("spacexai-api-pricing", b"$2 per million input", b"$3 per million input", "grok-4-6", 3.0),
        ("xiaomi-api-pricing", b"$0.435", b"$0.440", "mimo-v2-5-pro", 0.44),
        ("google-api-pricing", b"$0.75 through December", b"$0.80 through December", "gemini-3-8-flash", 0.8),
    ] {
        let content = changed(&body(id), old, new);
        let result = run_adapter(id, Some(content), None, None).unwrap_or_else(|error| panic!("{id}: {error:?}"));
        assert_eq!(num(model(&result, model_id).get("input").unwrap()), expected, "{id}");
    }
}

#[test]
fn qwen_currency_and_cache_modes_remain_distinct() {
    let result = run_adapter("qwen-api-pricing", None, None, None).unwrap();
    let row = model(&result, "qwen3-8-max-0902");
    assert_eq!(row.get_str("currency"), Some("CNY"));
    assert_eq!(rates(row, &["input", "output", "cachedInput"]), [12.0, 36.0, 1.5]);
    assert_eq!(rates(&tiers(row)[1], &["cachedInput", "cacheWrite"]), [1.0, 15.0]);
    let content = changed(&body("qwen-api-pricing"), "¥".as_bytes(), b"$");
    assert_value_error(run_adapter("qwen-api-pricing", Some(content), None, None), "");
}

#[test]
fn tinker_uses_serverless_not_training_sampling_rates() {
    let result = run_adapter("tinker-api-pricing", None, None, None).unwrap();
    assert_eq!(rates(model(&result, "inkling-small"), &["input", "cachedInput", "output"]), [0.3, 0.06, 1.2]);
    let content = changed(&body("tinker-api-pricing"), b":sampling-nvfp4", b":sampling-bf16");
    assert_value_error(run_adapter("tinker-api-pricing", Some(content), None, None), "serving configuration");
}

#[test]
fn minimax_preserves_input_context_and_priority_tiers() {
    let result = run_adapter("minimax-api-pricing", None, None, None).unwrap();
    let row = model(&result, "minimax-m3");
    let column = |key| tiers(row).iter().map(|tier| num(tier.get(key).unwrap())).collect::<Vec<_>>();
    assert_eq!(column("input"), [0.3, 0.6, 0.45, 0.9]);
    assert_eq!(column("output"), [1.2, 2.4, 1.8, 3.6]);
    let content = changed(&body("minimax-api-pricing"), b"512k input", b"256k input");
    assert_value_error(run_adapter("minimax-api-pricing", Some(content), None, None), "");
}

#[test]
fn google_published_future_rate_does_not_become_current_early() {
    let result = run_adapter("google-api-pricing", None, None, None).unwrap();
    assert_eq!(num(model(&result, "gemini-3-8-flash").get("input").unwrap()), 0.75);
    let source = with(&source("google-api-pricing"), "checkedAt", "2027-01-01T00:00:00+00:00".into());
    let future = parse_prices(&source, &body("google-api-pricing"), "text/html", &ledger(), None).unwrap();
    let row = model(&future, "gemini-3-8-flash");
    assert_eq!(num(row.get("input").unwrap()), 1.5);
    assert_eq!(tiers(row)[0].get_str("effectiveFrom"), Some("2027-01-01"));
}

#[test]
fn successful_source_check_clears_old_errors_without_pricing_harnesses() {
    let mut initial = ledger();
    let rows = initial.get_mut("models").and_then(Value::as_list_mut).unwrap();
    let harness = rows.iter_mut().find(|row| row.get_str("modelId").unwrap().contains("-harness-")).unwrap();
    let fields = harness.as_dict_mut().unwrap();
    fields.insert("stale".into(), true.into());
    fields.insert("freshness".into(), pydict! { "status" => "stale", "error" => "previous failure" });
    let harness = harness.clone();
    let result = run_adapter("deepseek-api-pricing", None, Some(&initial), None).unwrap();
    let row = model(&result, harness.get_str("modelId").unwrap());
    assert!(!row.get("stale").unwrap().truthy());
    let freshness = row.get("freshness").unwrap();
    assert_eq!(freshness.get_str("status"), Some("source-checked"));
    assert!(freshness.get("error").is_none());
    assert!(row.get("input").unwrap().is_null());
    assert_eq!(row.get("verifiedAt"), harness.get("verifiedAt"));
}

#[test]
fn unsupported_identity_or_wrong_provider_never_mutates_ledger() {
    let ledger = ledger();
    let openai = source("openai-api-pricing");
    let unsupported = with(&openai, "pricedModelIds", pylist!["gpt-5-6-sol-ultra"]);
    assert_value_error(parse_prices(&unsupported, &body("openai-api-pricing"), "text/html", &ledger, None), "");
    let other = with(&openai, "provider", "Other".into());
    let docs = condition_docs(&other);
    assert_value_error(parse_prices(&other, &body("openai-api-pricing"), "text/html", &ledger, Some(&docs)), "");
    assert_eq!(ledger, self::ledger());
}

#[test]
fn missing_stale_or_wrong_condition_document_fails_closed() {
    let openai = source("openai-api-pricing");
    let id = "openai-api-pricing";
    assert_value_error(run_adapter(id, None, None, Some(IndexMap::new())), "Missing current billing-condition");
    let mut docs = condition_docs(&openai);
    docs[0].checked_at = "2026-09-11T12:00:00+00:00".into();
    assert_value_error(run_adapter(id, None, None, Some(docs)), "not retrieved with this price check");
    let mut docs = condition_docs(&openai);
    docs[0].body = body("openai-context-sol");
    assert_value_error(run_adapter(id, None, None, Some(docs)), "model identity changed");
}

#[test]
fn current_context_breakpoint_change_rejects_unchanged_price_table() {
    let mut docs = condition_docs(&source("openai-api-pricing"));
    let astra = &mut docs[ASTRA];
    astra.body = changed(&astra.body, b"272K", b"300K");
    assert_value_error(run_adapter("openai-api-pricing", None, None, Some(docs)), "context threshold");
}

#[test]
fn current_cache_write_rule_and_model_page_prices_must_agree() {
    let openai = source("openai-api-pricing");
    for (old, new, needle) in [
        (&b"1.25x the uncached"[..], &b"1.5x the uncached"[..], "cache-write billing condition"),
        (b"$10.00", b"$11.00", "model-document rates disagree"),
    ] {
        let mut docs = condition_docs(&openai);
        let astra = &mut docs[ASTRA];
        astra.body = changed(&astra.body, old, new);
        assert_value_error(run_adapter("openai-api-pricing", None, None, Some(docs)), needle);
    }
}

fn mutate_every_condition_document(id: &str, old: &[u8], new: &[u8], require_change: bool) -> ConditionDocuments {
    let mut docs = condition_docs(&source(id));
    for document in docs.values_mut() {
        document.body =
            if require_change { changed(&document.body, old, new) } else { replace(&document.body, old, new) };
    }
    docs
}

#[test]
fn claude_context_premium_and_qwen_discount_changes_are_not_silent() {
    for (id, old, new) in [
        (
            "anthropic-api-pricing",
            "long-context requests are billed at",
            "long-context requests are billed at premium instead of",
        ),
        (
            "qwen-api-pricing",
            "Batch 折扣和缓存折扣不能同时用于同一请求。",
            "Batch 折扣和缓存折扣可以同时用于同一请求。",
        ),
    ] {
        let docs = mutate_every_condition_document(id, old.as_bytes(), new.as_bytes(), true);
        assert_value_error(run_adapter(id, None, None, Some(docs)), "");
    }
}

#[test]
fn new_qwen_promotion_end_date_requires_review() {
    let content = changed(&body("qwen-flash-api-pricing"), "限时5折".as_bytes(), "限时5折 至2026年9月30日".as_bytes());
    assert_value_error(run_adapter("qwen-flash-api-pricing", Some(content), None, None), "promotion end date");
}

#[test]
fn xiaomi_cache_promotion_and_mistral_currency_are_guarded() {
    for (id, old, new) in [
        ("xiaomi-api-pricing", &b"Limited-time Free"[..], &b"$0.10 / M tokens"[..]),
        ("mistral-api-pricing", b"USD", b"CAD"),
    ] {
        let content = changed(&body(id), old, new);
        assert_value_error(run_adapter(id, Some(content), None, None), "");
    }
}

#[test]
fn condition_provenance_is_from_current_bytes_and_exact_model() {
    let openai = source("openai-api-pricing");
    let priced = openai.get("pricedModelIds").and_then(Value::as_list).unwrap();
    let dependencies = condition_sources(&openai).unwrap();
    let result = run_adapter("openai-api-pricing", None, None, None).unwrap();
    for row in models(&result) {
        let model_id = row.get("modelId").unwrap();
        if !priced.contains(model_id) {
            continue;
        }
        let evidence = row.get("conditionsSources").and_then(Value::as_list).unwrap();
        assert_eq!(evidence.len(), 1, "{model_id:?}");
        let dependency =
            dependencies.iter().find(|d| d.model_ids.as_list().is_some_and(|ids| ids.contains(model_id))).unwrap();
        let evidence = &evidence[0];
        assert_eq!(evidence.get_str("url"), Some(dependency.url.as_str()));
        assert_eq!(evidence.get_str("sha256"), Some(sha256_hex(&body(dependency.id)).as_str()));
        assert_eq!(evidence.get_str("verifiedAt"), Some(CHECKED));
    }
}

#[test]
fn appended_billing_exception_is_rejected_even_when_old_rule_remains() {
    for (id, old, new) in [
        (
            "openai-api-pricing",
            "1.25x the uncached input token rate.",
            "1.25x the uncached input token rate. Enterprise requests incur another surcharge.",
        ),
        (
            "qwen-api-pricing",
            "Batch 折扣和缓存折扣不能同时用于同一请求。",
            "Batch 折扣和缓存折扣不能同时用于同一请求。企业请求例外。",
        ),
    ] {
        let docs = mutate_every_condition_document(id, old.as_bytes(), new.as_bytes(), false);
        assert_value_error(run_adapter(id, None, None, Some(docs)), "paragraph changed");
    }
}

#[test]
fn zero_unknown_and_malformed_cells_are_distinct() {
    assert_eq!(money("$0.00"), Ok(Some(0.0)));
    assert_eq!(money("Free"), Ok(Some(0.0)));
    assert_eq!(money("-"), Ok(None));
    for value in ["$10 $20", "$-1", "$NaN", "$1 per 1K tokens", "1.00", "$inf"] {
        let error = money(value).expect_err(value);
        assert!(error.is_value_error(), "{value}: {error:?}");
    }
}

#[test]
fn input_bounds_and_non_html_are_rejected() {
    let openai = source("openai-api-pricing");
    let ledger = ledger();
    let oversized = vec![b'x'; 5 * 1024 * 1024 + 1];
    for (content, mime) in [(&b""[..], "text/html"), (&oversized[..], "text/html"), (b"{}", "application/json")] {
        assert_value_error(parse_prices(&openai, content, mime, &ledger, None), "");
    }
}
