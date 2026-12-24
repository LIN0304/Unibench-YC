//! The fixed-source refresh service that replaced `SourceService` in `backend/service.py`.
//!
//! It owns the registry, refresh jobs and their bounded worker pool, the snapshot cache,
//! the merged pricing ledger and opt-in monitoring. One lock guards the mutable
//! bookkeeping (source states, the event history, refresh and monitor settings and the
//! cache byte count), as the Python service's `RLock` did: network fetches run outside it,
//! and a price update holds it from reading the ledger to writing the cache. Errors keep
//! their Python exception classes and messages because callers choose what to catch by
//! class: the HTTP layer maps them to statuses, and a refresh worker records them.
//!
//! Known deviation: when `data/pricing/models.json` repeats a model identity, Python
//! shares one cached row between the repeats, so a later stale marking or price update
//! reaches both; here each repeat is its own copy. The committed ledger keeps identities
//! unique (a test checks this), so the shared case does not arise.

use crate::backend::fetcher::{self, Fetched};
use crate::backend::pricing::{self, ConditionDocument, ConditionDocuments};
use crate::backend::sources::{self, DEFAULT_RESPONSE_BYTES, MAX_REVIEWED_RESPONSE_BYTES};
use crate::fsio;
use crate::pipeline::{exception_name, glob_suffix, sha256_hex};
use crate::py::dt::DateTime;
use crate::py::int::{int_add, is_int, is_negative};
use crate::py::json::{self, Dict, Dump, Value};
use crate::py::obj::{HashKey, KeyedDict, contains, dict_get, hash_key, item, iterate, py_lt, py_str, str_item};
use crate::py::text::{self, prefix_chars};
use crate::py::url::urlsplit;
use crate::py::{Exc, PyErr, PyResult};
use crate::{pydict, pylist};
use indexmap::IndexMap;
use std::collections::{HashMap, HashSet, VecDeque};
use std::ops::{Deref, DerefMut};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError, RwLock, Weak, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const SERVICE_NAME: &str = "unibench-local-sources/1";
pub const MAX_CACHE_BYTES: u64 = 256 * 1024 * 1024;
pub const DISK_RESERVE_BYTES: u64 = 32 * 1024 * 1024;
pub const PRICE_MAX_AGE_SECONDS: i64 = 24 * 60 * 60;
const MAX_STATE_FILE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_LEDGER_FILE_BYTES: u64 = 4 * 1024 * 1024;
const EVENT_HISTORY: usize = 250;
const STATUS_EVENTS: usize = 30;
const MAX_SELECTED_IDS: usize = 5000;
const MAX_WORKERS: i64 = 8;
/// Nesting Python's JSON decoder still accepts in a request handler or refresh worker
/// before its C recursion limit raises `RecursionError` (CPython 3.13).
pub const SERVICE_JSON_DEPTH: usize = 9996;
/// The same limit for the state cache read during startup, a few frames deeper.
pub const STARTUP_JSON_DEPTH: usize = 9992;
/// Stack for every service thread: nested JSON within the limits above is parsed, copied,
/// encoded and dropped recursively.
pub const THREAD_STACK: usize = 64 * 1024 * 1024;

const STATE_FIELDS: [&str; 16] = [
    "status",
    "checkedAt",
    "lastCheckedAt",
    "lastSuccessAt",
    "sha256",
    "bytes",
    "contentType",
    "finalUrl",
    "httpStatus",
    "firstCheck",
    "contentChanged",
    "changeCount",
    "error",
    "lastChangedAt",
    "pricingStatus",
    "pricingError",
];
const STATUSES: [&str; 4] = ["pending", "unchanged", "changed", "error"];
/// Refresh and monitor scopes and the source kind each selects (`None`: every source).
const SCOPES: [(&str, Option<&str>); 12] = [
    ("all", None),
    ("price", Some("pricing")),
    ("prices", Some("pricing")),
    ("pricing", Some("pricing")),
    ("report", Some("report")),
    ("reports", Some("report")),
    ("benchmark", Some("benchmark")),
    ("benchmarks", Some("benchmark")),
    ("release", Some("release")),
    ("releases", Some("release")),
    ("review", Some("review")),
    ("research", Some("research")),
];
const BILLING_CONDITIONS_UNCHECKED: &str =
    "Current billing conditions have not been checked by this adapter version. Fetch this source to verify them.";
const VERIFICATION_EXPIRED: &str =
    "Last successful pricing verification is older than 24 hours. Fetch official pricing to verify current rates.";
const VERIFICATION_INVALID: &str =
    "Pricing has no valid verification time. Fetch official pricing to verify current rates.";

static NULL: Value = Value::Null;

/// `retrieve(url, allowed_hosts[, max_bytes=...])`: the limit is passed only for sources
/// that declare one, as the Python service did.
pub type FetchFn = dyn Fn(&str, &HashSet<String>, Option<i64>) -> PyResult<Fetched> + Send + Sync;
/// `parse_prices(source, body, content_type, ledger, condition_documents=...)`.
pub type ParsePricesFn =
    dyn Fn(&Value, &[u8], &str, &Value, Option<&ConditionDocuments>) -> PyResult<Value> + Send + Sync;
/// `shutil.disk_usage(path).free`.
pub type DiskFreeFn = dyn Fn(&Path) -> PyResult<u64> + Send + Sync;
/// `now()`: the current UTC time in ISO format.
pub type ClockFn = dyn Fn() -> String + Send + Sync;

/// The service's replaceable collaborators; tests substitute them as the Python tests
/// patched the module.
#[derive(Clone)]
struct Hooks {
    fetch: Arc<FetchFn>,
    parse_prices: Arc<ParsePricesFn>,
    disk_free: Arc<DiskFreeFn>,
    now: Arc<ClockFn>,
    max_cache_bytes: u64,
}

impl Default for Hooks {
    fn default() -> Self {
        Hooks {
            fetch: Arc::new(default_fetch),
            parse_prices: Arc::new(pricing::parse_prices),
            disk_free: Arc::new(fsio::disk_free),
            now: Arc::new(|| DateTime::now_utc().isoformat()),
            max_cache_bytes: MAX_CACHE_BYTES,
        }
    }
}

fn default_fetch(url: &str, hosts: &HashSet<String>, max_bytes: Option<i64>) -> PyResult<Fetched> {
    fetcher::retrieve(url, hosts, max_bytes.unwrap_or(fetcher::MAX_BYTES))
}

/// What the lock guards.
struct State {
    states: IndexMap<String, Dict>,
    events: VecDeque<Value>,
    /// A Python int: a restored cache may carry one beyond 64 bits.
    event_id: Value,
    refresh: Dict,
    monitor: Dict,
    cache_bytes: i128,
}

/// Where a refresh worker or the scheduler can see that the service is closing.
#[derive(Default)]
struct StopSignal {
    stopped: Mutex<bool>,
    signal: Condvar,
}

impl StopSignal {
    fn set(&self) {
        *self.stopped.lock().unwrap_or_else(PoisonError::into_inner) = true;
        self.signal.notify_all();
    }

    fn is_set(&self) -> bool {
        *self.stopped.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `stop_event.wait(timeout)`: true once the service is closing.
    fn wait(&self, timeout: Duration) -> bool {
        let stopped = self.stopped.lock().unwrap_or_else(PoisonError::into_inner);
        let (stopped, _) = self
            .signal
            .wait_timeout_while(stopped, timeout, |stopped| !*stopped)
            .unwrap_or_else(PoisonError::into_inner);
        *stopped
    }
}

/// How `SourceService` is opened: `SourceService(root, cache=None, fetch=retrieve, workers=6)`.
pub struct Options {
    pub root: PathBuf,
    /// The snapshot and state cache; `root/.unibench-cache/live-sources` when absent.
    pub cache: Option<PathBuf>,
    pub fetch: Option<Arc<FetchFn>>,
    /// Refresh workers, clamped to 1..=8.
    pub workers: i64,
}

impl Options {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Options { root: root.into(), cache: None, fetch: None, workers: 6 }
    }
}

/// A price update's input: the fetched pricing document with its billing-condition
/// documents, or the failure to record (`update_prices(source, error=...)`).
enum PriceInput<'a> {
    Fetched(&'a Fetched, &'a ConditionDocuments),
    Failed(String),
}

/// A pricing source whose last price update failed, as the ledger reports it.
struct StalePricing {
    model_ids: HashSet<HashKey>,
    checked_at: Value,
    error: Value,
}

pub struct SourceService {
    root: RwLock<PathBuf>,
    cache: PathBuf,
    sources: Vec<Value>,
    coverage: Vec<Value>,
    registry_version: String,
    model_coverage: Vec<Value>,
    by_id: HashMap<String, usize>,
    /// Per source, `(name + " " + url + " " + " ".join(relatedIds)).lower()`.
    search_text: Vec<String>,
    with_model_source: usize,
    pricing_dependencies: RwLock<IndexMap<String, Vec<Value>>>,
    allowed_hosts: HashSet<String>,
    workers: usize,
    hooks: RwLock<Hooks>,
    state: Mutex<State>,
    /// The thread holding `state`, for [`SourceService::lock_is_owned`].
    owner: AtomicU64,
    /// Signalled on every event.
    changed: Condvar,
    stop: Arc<StopSignal>,
    scheduler: Mutex<Option<JoinHandle<()>>>,
    coverage_body: OnceLock<Vec<u8>>,
}

/// The state lock as the service holds it: it records the owning thread so a fetch can
/// assert it runs outside the lock, as the Python tests did with `RLock._is_owned()`.
struct Guard<'a> {
    inner: Option<MutexGuard<'a, State>>,
    owner: &'a AtomicU64,
}

impl Deref for Guard<'_> {
    type Target = State;
    fn deref(&self) -> &State {
        self.inner.as_ref().expect("guard holds the lock")
    }
}

impl DerefMut for Guard<'_> {
    fn deref_mut(&mut self) -> &mut State {
        self.inner.as_mut().expect("guard holds the lock")
    }
}

impl Drop for Guard<'_> {
    fn drop(&mut self) {
        if self.inner.is_some() {
            self.owner.store(0, Ordering::Relaxed);
        }
    }
}

/// A process-unique token for the current thread (never 0).
fn thread_token() -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    thread_local! {
        static TOKEN: u64 = NEXT.fetch_add(1, Ordering::Relaxed);
    }
    TOKEN.with(|token| *token)
}

/// `time.time()`.
fn unix_time() -> f64 {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    nanos as f64 / 1e9
}

/// `time.time_ns()`.
fn unix_time_ns() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)
}

/// `datetime.fromtimestamp(time.time() + seconds, timezone.utc).isoformat()`.
fn isoformat_after(seconds: f64) -> String {
    DateTime::from_timestamp_utc(unix_time() + seconds).isoformat()
}

/// A thread with the service stack size.
fn spawn(name: &str, body: impl FnOnce() + Send + 'static) -> PyResult<JoinHandle<()>> {
    thread::Builder::new()
        .name(name.to_owned())
        .stack_size(THREAD_STACK)
        .spawn(body)
        .map_err(|_| PyErr::new(Exc::RuntimeError, "can't start new thread"))
}

/// What `threading.excepthook` reports for an exception that ends a service thread (the
/// traceback lines are not reproduced).
fn report_thread_exception(thread: &str, error: &PyErr) {
    if error.msg.is_empty() {
        eprintln!("Exception in thread {thread}:\n{}", exception_name(error));
    } else {
        eprintln!("Exception in thread {thread}:\n{}: {}", exception_name(error), error.msg);
    }
}

/// The entries of a `pydict!` literal.
fn entries(value: Value) -> Dict {
    match value {
        Value::Dict(entries) => entries,
        _ => unreachable!("pydict! builds a dict"),
    }
}

fn is_any(error: &PyErr, classes: &[Exc]) -> bool {
    classes.iter().any(|class| error.exc.is_a(*class))
}

/// `model.get("modelId", model.get("id"))`.
fn identity(model: &Value) -> PyResult<&Value> {
    let fallback = dict_get(model, "id")?;
    Ok(dict_get(model, "modelId")?.or(fallback).unwrap_or(&NULL))
}

/// `a.get(key) or b.get(other)` for two optional dict values.
fn either<'a>(first: Option<&'a Value>, second: Option<&'a Value>) -> &'a Value {
    match first {
        Some(value) if value.truthy() => value,
        _ => second.unwrap_or(&NULL),
    }
}

/// `{**value}`: a copy of a mapping, or the `TypeError` dict unpacking raises.
fn spread(value: Option<&Value>) -> PyResult<Dict> {
    match value {
        None => Ok(Dict::new()),
        Some(Value::Dict(entries)) => Ok(entries.clone()),
        Some(other) => Err(PyErr::type_error(format!("'{}' object is not a mapping", other.type_name()))),
    }
}

/// `value == text` for an optional dict value.
fn equals(value: Option<&Value>, text: &str) -> bool {
    value.is_some_and(|v| v.as_str() == Some(text))
}

/// `for model in ledger["models"]` when every loop body starts with `model.get(...)`: the
/// rows to update, or the error Python raises before any row is touched. An absent key
/// iterates as empty for `.get("models", [])`, and raises the subscript's `KeyError` otherwise.
fn rows_mut(ledger: &mut Dict, missing_is_empty: bool) -> PyResult<&mut [Value]> {
    let Some(models) = ledger.get_mut("models") else {
        return if missing_is_empty { Ok(&mut []) } else { Err(PyErr::key("models")) };
    };
    match models {
        Value::List(rows) => Ok(rows),
        Value::Dict(entries) if entries.is_empty() => Ok(&mut []),
        Value::Str(s) if s.is_empty() => Ok(&mut []),
        Value::Dict(_) | Value::Str(_) => Err(PyErr::new(Exc::AttributeError, "'str' object has no attribute 'get'")),
        other => Err(PyErr::type_error(format!("'{}' object is not iterable", other.type_name()))),
    }
}

fn row_mut(model: &mut Value) -> &mut Dict {
    model.as_dict_mut().expect("a row whose .get succeeded is a dict")
}

/// The time a ledger row was last verified, as `prices()` compares cached and bundled rows.
fn verified(model: &Value) -> PyResult<f64> {
    let last_success = match dict_get(model, "freshness")? {
        Some(freshness) => dict_get(freshness, "lastSuccessAt")?,
        None => None,
    };
    let value = either(last_success, dict_get(model, "verifiedAt")?);
    if !value.truthy() {
        return Ok(0.0);
    }
    let Value::Str(text) = value else {
        return Err(PyErr::new(
            Exc::AttributeError,
            format!("'{}' object has no attribute 'replace'", value.type_name()),
        ));
    };
    match DateTime::fromisoformat(&text.replace('Z', "+00:00")) {
        Ok(time) => Ok(time.timestamp()),
        Err(error) if is_any(&error, &[Exc::ValueError, Exc::TypeError]) => Ok(0.0),
        Err(error) => Err(error),
    }
}

/// How long ago a verified row was last verified, or why its time is unusable.
fn verification_age(last_success: &Value, current_time: f64) -> Result<f64, PyErr> {
    let Value::Str(text) = last_success else {
        return Err(PyErr::new(
            Exc::AttributeError,
            format!("'{}' object has no attribute 'replace'", last_success.type_name()),
        ));
    };
    let timestamp = DateTime::fromisoformat(&text.replace('Z', "+00:00"))?;
    if timestamp.offset.is_none() {
        return Err(PyErr::value("Verification timestamp needs a timezone"));
    }
    let age = current_time - timestamp.timestamp();
    if age < -300.0 {
        return Err(PyErr::value("Verification timestamp is in the future"));
    }
    Ok(age)
}

/// `read(path)` in `prices()`: a ledger file, or an empty ledger when there is none.
fn read_ledger(path: &Path) -> PyResult<Value> {
    if !fsio::path_is_file(path)? {
        return Ok(pydict! { "asOf" => Value::Null, "models" => pylist![] });
    }
    if fsio::file_size(path)? > MAX_LEDGER_FILE_BYTES {
        return Err(PyErr::value("Pricing ledger exceeds the byte limit"));
    }
    Ok(json::loads_within(&fsio::read_text(path)?, SERVICE_JSON_DEPTH)?)
}

/// The bundled ledger with each row replaced by its cached counterpart when that is from
/// the same source and provider and at least as recently verified.
fn merge_ledgers(base: Value, cached: &Value) -> PyResult<Dict> {
    let mut existing = KeyedDict::default();
    let cached_models = dict_get(cached, "models")?.cloned().unwrap_or_else(|| pylist![]);
    for model in iterate(&cached_models)?.iter() {
        existing.insert(identity(model)?.clone(), model.clone())?;
    }
    let Value::Dict(mut ledger) = base else { unreachable!("the bundled ledger answered .get") };
    let mut models = Vec::new();
    for model in iterate(&ledger["models"])?.iter() {
        let prior = existing.get(identity(model)?)?;
        let chosen = match prior {
            Some(prior)
                if prior.truthy()
                    && *dict_get(prior, "sourceUrl")?.unwrap_or(&NULL)
                        == *dict_get(model, "sourceUrl")?.unwrap_or(&NULL)
                    && *dict_get(prior, "provider")?.unwrap_or(&NULL)
                        == *dict_get(model, "provider")?.unwrap_or(&NULL)
                    && verified(prior)? >= verified(model)? =>
            {
                prior.clone()
            }
            _ => model.clone(),
        };
        models.push(chosen);
    }
    let dates: Vec<&str> =
        [ledger.get("asOf"), dict_get(cached, "asOf")?].into_iter().flatten().filter_map(Value::as_str).collect();
    let as_of = dates.iter().max().map_or(Value::Null, |date| Value::from(*date));
    ledger.insert("models".to_owned(), Value::List(models));
    ledger.insert("asOf".to_owned(), as_of);
    Ok(ledger)
}

impl SourceService {
    /// Load the registry and the saved state, then start the monitor's scheduler.
    pub fn open(options: Options) -> PyResult<Arc<SourceService>> {
        let root = options.root;
        let cache = match options.cache {
            Some(cache) if !cache.as_os_str().is_empty() => cache,
            _ => root.join(".unibench-cache/live-sources"),
        };
        let (sources, coverage, registry_version) = sources::load_sources(&root)?;
        let model_coverage = sources::load_model_coverage(&root)?;
        let mut by_id = HashMap::new();
        let mut search_text = Vec::with_capacity(sources.len());
        for (index, source) in sources.iter().enumerate() {
            by_id.insert(str_item(source, "id")?.to_owned(), index);
            let related: Vec<String> = iterate(item(source, "relatedIds")?)?.iter().map(py_str).collect();
            let haystack = format!("{} {} {}", str_item(source, "name")?, str_item(source, "url")?, related.join(" "));
            search_text.push(text::lower(&haystack));
        }
        let with_model_source = model_coverage
            .iter()
            .filter(|model| {
                ["releaseSourceUrl", "reports", "pricingSourceUrl"]
                    .iter()
                    .any(|key| model.get(key).is_some_and(Value::truthy))
            })
            .count();
        let mut pricing_dependencies = IndexMap::new();
        for source in &sources {
            if let Some(pricing_source) = dict_get(source, "pricingSource")?
                && pricing_source.truthy()
            {
                let dependencies = pricing::condition_sources(pricing_source)?;
                pricing_dependencies.insert(
                    str_item(source, "id")?.to_owned(),
                    dependencies.iter().map(pricing::Dependency::to_value).collect(),
                );
            }
        }
        let mut allowed_hosts = HashSet::new();
        for source in &sources {
            allowed_hosts.insert(str_item(source, "host")?.to_owned());
        }
        for dependencies in pricing_dependencies.values() {
            for dependency in dependencies {
                let id = str_item(dependency, "id")?;
                if id.is_empty() || id.chars().any(|c| !matches!(c, 'a'..='z' | '0'..='9' | '-')) {
                    return Err(PyErr::value("Invalid fixed pricing-condition source identity"));
                }
                if let Some(host) = urlsplit(&sources::normalized_url(item(dependency, "url")?)?)?.hostname() {
                    allowed_hosts.insert(host);
                }
            }
        }
        let with_www: Vec<String> =
            allowed_hosts.iter().filter(|host| !host.starts_with("www.")).map(|host| format!("www.{host}")).collect();
        allowed_hosts.extend(with_www);
        let without_www: Vec<String> =
            allowed_hosts.iter().filter_map(|host| host.strip_prefix("www.")).map(str::to_owned).collect();
        allowed_hosts.extend(without_www);
        let mut cache_bytes: i128 = 0;
        for path in glob_suffix(&cache.join("snapshots"), ".body") {
            if fsio::path_is_file(&path)? {
                cache_bytes += i128::from(fsio::file_size(&path)?);
            }
        }
        let mut hooks = Hooks::default();
        if let Some(fetch) = options.fetch {
            hooks.fetch = fetch;
        }
        let state = State {
            states: IndexMap::new(),
            events: VecDeque::new(),
            event_id: Value::Int(0),
            refresh: initial_refresh(),
            monitor: initial_monitor(),
            cache_bytes,
        };
        let service = Arc::new(SourceService {
            root: RwLock::new(root),
            cache,
            sources,
            coverage,
            registry_version,
            model_coverage,
            by_id,
            search_text,
            with_model_source,
            pricing_dependencies: RwLock::new(pricing_dependencies),
            allowed_hosts,
            workers: options.workers.clamp(1, MAX_WORKERS) as usize,
            hooks: RwLock::new(hooks),
            state: Mutex::new(state),
            owner: AtomicU64::new(0),
            changed: Condvar::new(),
            stop: Arc::new(StopSignal::default()),
            scheduler: Mutex::new(None),
            coverage_body: OnceLock::new(),
        });
        {
            let mut state = service.lock();
            service.load_state(&mut state)?;
        }
        let weak = Arc::downgrade(&service);
        let stop = Arc::clone(&service.stop);
        let handle = spawn("source-monitor", move || schedule(&weak, &stop))?;
        *service.scheduler.lock().unwrap_or_else(PoisonError::into_inner) = Some(handle);
        Ok(service)
    }

    fn lock(&self) -> Guard<'_> {
        let inner = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        self.owner.store(thread_token(), Ordering::Relaxed);
        Guard { inner: Some(inner), owner: &self.owner }
    }

    /// `condition.wait(timeout)`: release the lock until an event or the timeout.
    fn wait<'a>(&'a self, mut guard: Guard<'a>, timeout: Duration) -> Guard<'a> {
        let inner = guard.inner.take().expect("guard holds the lock");
        self.owner.store(0, Ordering::Relaxed);
        drop(guard);
        let (inner, _) = self.changed.wait_timeout(inner, timeout).unwrap_or_else(PoisonError::into_inner);
        self.owner.store(thread_token(), Ordering::Relaxed);
        Guard { inner: Some(inner), owner: &self.owner }
    }

    /// Whether the calling thread holds the service lock (`RLock._is_owned()`).
    pub fn lock_is_owned(&self) -> bool {
        self.owner.load(Ordering::Relaxed) == thread_token()
    }

    fn hooks(&self) -> Hooks {
        self.hooks.read().unwrap_or_else(PoisonError::into_inner).clone()
    }

    fn hooks_mut(&self) -> std::sync::RwLockWriteGuard<'_, Hooks> {
        self.hooks.write().unwrap_or_else(PoisonError::into_inner)
    }

    fn now(&self) -> String {
        let clock = Arc::clone(&self.hooks.read().unwrap_or_else(PoisonError::into_inner).now);
        clock()
    }

    pub fn root(&self) -> PathBuf {
        self.root.read().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// `service.root = path`: where the bundled ledger, the build and the advisory
    /// evidence are read from.
    pub fn set_root(&self, root: impl Into<PathBuf>) {
        *self.root.write().unwrap_or_else(PoisonError::into_inner) = root.into();
    }

    pub fn cache_dir(&self) -> &Path {
        &self.cache
    }

    pub fn sources(&self) -> &[Value] {
        &self.sources
    }

    pub fn source(&self, id: &str) -> Option<&Value> {
        self.by_id.get(id).map(|&index| &self.sources[index])
    }

    pub fn coverage(&self) -> &[Value] {
        &self.coverage
    }

    pub fn model_coverage(&self) -> &[Value] {
        &self.model_coverage
    }

    pub fn registry_version(&self) -> &str {
        &self.registry_version
    }

    pub fn allowed_hosts(&self) -> &HashSet<String> {
        &self.allowed_hosts
    }

    pub fn workers(&self) -> usize {
        self.workers
    }

    pub fn set_fetch(
        &self,
        fetch: impl Fn(&str, &HashSet<String>, Option<i64>) -> PyResult<Fetched> + Send + Sync + 'static,
    ) {
        self.hooks_mut().fetch = Arc::new(fetch);
    }

    pub fn fetch_hook(&self) -> Arc<FetchFn> {
        self.hooks().fetch
    }

    pub fn set_parse_prices(
        &self,
        parse: impl Fn(&Value, &[u8], &str, &Value, Option<&ConditionDocuments>) -> PyResult<Value> + Send + Sync + 'static,
    ) {
        self.hooks_mut().parse_prices = Arc::new(parse);
    }

    pub fn set_disk_free(&self, disk_free: impl Fn(&Path) -> PyResult<u64> + Send + Sync + 'static) {
        self.hooks_mut().disk_free = Arc::new(disk_free);
    }

    pub fn set_max_cache_bytes(&self, limit: u64) {
        self.hooks_mut().max_cache_bytes = limit;
    }

    pub fn set_clock(&self, clock: impl Fn() -> String + Send + Sync + 'static) {
        self.hooks_mut().now = Arc::new(clock);
    }

    /// The fixed billing-condition documents of a pricing source, as `{"id", "url", "modelIds"}`.
    pub fn pricing_dependencies(&self, source_id: &str) -> Vec<Value> {
        self.pricing_dependencies
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .get(source_id)
            .cloned()
            .unwrap_or_default()
    }

    pub fn set_pricing_dependencies(&self, source_id: &str, dependencies: Vec<Value>) {
        self.pricing_dependencies
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(source_id.to_owned(), dependencies);
    }

    /// A copy of one source's saved state.
    pub fn state_of(&self, source_id: &str) -> Option<Dict> {
        self.lock().states.get(source_id).cloned()
    }

    /// Edit the saved states under the lock.
    pub fn update_states<R>(&self, edit: impl FnOnce(&mut IndexMap<String, Dict>) -> R) -> R {
        edit(&mut self.lock().states)
    }

    pub fn event_count(&self) -> usize {
        self.lock().events.len()
    }

    /// `emit(event_type)` with no source or message.
    pub fn emit_event(&self, event_type: &str) {
        let mut state = self.lock();
        self.emit(&mut state, event_type, None, "");
    }

    /// `save_state()` under the lock.
    pub fn save_state_now(&self) -> PyResult<()> {
        let state = self.lock();
        self.save_state(&state)
    }

    pub fn is_stopped(&self) -> bool {
        self.stop.is_set()
    }

    /// Stop the monitor's scheduler; refresh jobs already running finish on their own.
    pub fn close(&self) {
        self.stop.set();
        self.changed.notify_all();
        let handle = self.scheduler.lock().unwrap_or_else(PoisonError::into_inner).take();
        if let Some(handle) = handle
            && handle.thread().id() != thread::current().id()
        {
            let _ = handle.join();
        }
    }

    fn load_state(&self, state: &mut State) -> PyResult<()> {
        let path = self.cache.join("state.json");
        if !(fsio::path_is_file(&path)? && fsio::file_size(&path)? <= MAX_STATE_FILE_BYTES) {
            return Ok(());
        }
        match self.restore_states(&path, state) {
            Ok(states) => state.states = states,
            Err(error) if is_any(&error, &[Exc::OSError, Exc::ValueError, Exc::TypeError]) => {
                state.states = IndexMap::new();
            }
            Err(error) => return Err(error),
        }
        Ok(())
    }

    /// The saved states of registered sources, limited to known fields; interrupted or
    /// unknown statuses become errors so they are never mistaken for success.
    fn restore_states(&self, path: &Path, state: &mut State) -> PyResult<IndexMap<String, Dict>> {
        let saved = json::loads_within(&fsio::read_text(path)?, STARTUP_JSON_DEPTH)?;
        let Value::Dict(saved) = saved else {
            return Err(PyErr::value("Invalid cached source state"));
        };
        let saved_states = match saved.get("states") {
            None => None,
            Some(Value::Dict(states)) => Some(states),
            Some(_) => return Err(PyErr::value("Invalid cached source state")),
        };
        let previous_event_id = saved.get("lastEventId").cloned().unwrap_or(Value::Int(0));
        state.event_id = if is_int(&previous_event_id) && !is_negative(&previous_event_id) {
            previous_event_id
        } else {
            Value::Int(0)
        };
        let mut restored = IndexMap::new();
        for (key, value) in saved_states.into_iter().flatten() {
            if let Value::Dict(fields) = value
                && self.by_id.contains_key(key)
            {
                let kept: Dict = fields
                    .iter()
                    .filter(|(field, _)| STATE_FIELDS.contains(&field.as_str()))
                    .map(|(field, value)| (field.clone(), value.clone()))
                    .collect();
                restored.insert(key.clone(), kept);
            }
        }
        for record in restored.values_mut() {
            if equals(record.get("status"), "checking") {
                record.insert("status".to_owned(), "error".into());
                record.insert(
                    "error".to_owned(),
                    "Previous refresh was interrupted; last successful snapshot retained.".into(),
                );
            }
            let known = match hash_key(record.get("status").unwrap_or(&NULL))? {
                HashKey::Str(status) => STATUSES.contains(&status.as_str()),
                _ => false,
            };
            if !known {
                record.insert("status".to_owned(), "error".into());
                record.insert("error".to_owned(), "Invalid cached status; refresh this source.".into());
            }
            let count = record.get("changeCount").unwrap_or(&Value::Int(0));
            if !is_int(count) || is_negative(count) {
                record.insert("changeCount".to_owned(), Value::Int(0));
            }
        }
        Ok(restored)
    }

    fn save_state(&self, state: &State) -> PyResult<()> {
        let states: Dict = state.states.iter().map(|(id, record)| (id.clone(), Value::Dict(record.clone()))).collect();
        let document = pydict! {
            "schemaVersion" => 1,
            "states" => Value::Dict(states),
            "lastEventId" => state.event_id.clone(),
        };
        let text = Dump::new().ensure_ascii(false).dumps_strict(&document)?;
        fsio::write_atomic(&self.cache.join("state.json"), text.as_bytes())
    }

    /// Replace a source's snapshot, keeping the previous one when the response is over its
    /// limit, the cache would exceed its budget or the disk would run low.
    fn save_snapshot(&self, source_id: &str, body: &[u8], max_bytes: &Value) -> PyResult<()> {
        let length = body.len() as u64;
        let within = matches!(max_bytes, Value::Int(limit)
            if 0 < *limit && *limit <= MAX_REVIEWED_RESPONSE_BYTES && length <= *limit as u64);
        if !within {
            return Err(PyErr::value("Source response exceeds the byte limit"));
        }
        let target = self.cache.join("snapshots").join(format!("{source_id}.body"));
        let hooks = self.hooks();
        let root = self.root();
        let mut state = self.lock();
        let old_size = if fsio::path_is_file(&target)? { fsio::file_size(&target)? } else { 0 };
        if state.cache_bytes - i128::from(old_size) + i128::from(length) > i128::from(hooks.max_cache_bytes) {
            return Err(PyErr::value(
                "Local source snapshot cache reached its 256 MiB limit; previous evidence retained",
            ));
        }
        if i128::from((hooks.disk_free)(&root)?) < i128::from(length) + i128::from(DISK_RESERVE_BYTES) {
            return Err(PyErr::value("Insufficient free disk space; previous source snapshot retained"));
        }
        fsio::write_atomic(&target, body)?;
        state.cache_bytes += i128::from(length) - i128::from(old_size);
        Ok(())
    }

    /// The pricing sources whose last update failed, read under the lock.
    fn stale_pricing(&self, state: &State) -> Vec<StalePricing> {
        let mut stale = Vec::new();
        for source in &self.sources {
            let record = source.get_str("id").and_then(|id| state.states.get(id));
            if source.get_str("kind") != Some("pricing")
                || !equals(record.and_then(|r| r.get("pricingStatus")), "stale")
            {
                continue;
            }
            let model_ids = source
                .get("modelIds")
                .and_then(Value::as_list)
                .map(|ids| ids.iter().filter_map(|id| hash_key(id).ok()).collect())
                .unwrap_or_default();
            let record = record.expect("a stale source has a state");
            stale.push(StalePricing {
                model_ids,
                checked_at: record.get("lastCheckedAt").cloned().unwrap_or(Value::Null),
                error: either(record.get("pricingError"), record.get("error")).clone(),
            });
        }
        stale
    }

    /// Model identity → the billing-condition URLs a verified row must document.
    fn required_conditions(&self) -> PyResult<HashMap<HashKey, HashSet<HashKey>>> {
        let dependencies = self.pricing_dependencies.read().unwrap_or_else(PoisonError::into_inner);
        let mut required: HashMap<HashKey, HashSet<HashKey>> = HashMap::new();
        for dependency in dependencies.values().flatten() {
            for model_id in iterate(item(dependency, "modelIds")?)?.iter() {
                let urls = required.entry(hash_key(model_id)?).or_default();
                urls.insert(hash_key(item(dependency, "url")?)?);
            }
        }
        Ok(required)
    }

    /// The pricing ledger: bundled rows merged with newer compatible cached rows, then
    /// marked stale where billing conditions are unchecked, the last update failed or the
    /// last verification is older than 24 hours. Prices themselves are never altered.
    pub fn prices(&self) -> PyResult<Value> {
        let stale = {
            let state = self.lock();
            self.stale_pricing(&state)
        };
        self.ledger(&stale)
    }

    fn ledger(&self, stale: &[StalePricing]) -> PyResult<Value> {
        let base = read_ledger(&self.root().join("data/pricing/models.json"))?;
        let cached = read_ledger(&self.cache.join("prices.json"))?;
        let mut ledger = if dict_get(&base, "models")?.is_some_and(Value::truthy) {
            merge_ledgers(base, &cached)?
        } else {
            let chosen = if dict_get(&cached, "models")?.is_some_and(Value::truthy) { cached } else { base };
            match chosen {
                Value::Dict(ledger) => ledger,
                _ => unreachable!("both ledgers answered .get"),
            }
        };
        let required = self.required_conditions()?;
        for model in rows_mut(&mut ledger, false)? {
            let Some(urls) = required.get(&hash_key(dict_get(model, "modelId")?.unwrap_or(&NULL))?) else {
                continue;
            };
            if !equals(dict_get(model, "priceStatus")?, "verified") {
                continue;
            }
            let version = dict_get(model, "adapterVersion")?.cloned().unwrap_or(Value::Int(0));
            let mut documented = HashSet::new();
            let listed = dict_get(model, "conditionsSources")?.cloned().unwrap_or_else(|| pylist![]);
            for entry in iterate(&listed)?.iter() {
                let model_id = dict_get(model, "modelId")?.unwrap_or(&NULL);
                let linked = dict_get(entry, "modelIds")?.cloned().unwrap_or_else(|| pylist![]);
                if contains(&linked, model_id)? {
                    documented.insert(hash_key(dict_get(entry, "url")?.unwrap_or(&NULL))?);
                }
            }
            let outdated = match &version {
                Value::Int(version) => *version < 2,
                Value::BigInt(version) => version.starts_with('-'),
                _ => true,
            };
            if outdated || !urls.is_subset(&documented) {
                let row = row_mut(model);
                let freshness = row.get("freshness").cloned();
                row.insert("stale".to_owned(), Value::Bool(true));
                let mut updated = spread(freshness.as_ref())?;
                let last_success = match &freshness {
                    Some(previous) => either(dict_get(previous, "lastSuccessAt")?, row.get("verifiedAt")).clone(),
                    None => row.get("verifiedAt").cloned().unwrap_or(Value::Null),
                };
                updated.insert("status".to_owned(), "stale".into());
                updated.insert("error".to_owned(), BILLING_CONDITIONS_UNCHECKED.into());
                updated.insert("lastSuccessAt".to_owned(), last_success);
                row.insert("freshness".to_owned(), Value::Dict(updated));
            }
        }
        for source in stale {
            for model in rows_mut(&mut ledger, false)? {
                if !source.model_ids.contains(&hash_key(identity(model)?)?) {
                    continue;
                }
                let row = row_mut(model);
                let freshness = row.get("freshness").cloned();
                row.insert("stale".to_owned(), Value::Bool(true));
                let mut updated = spread(freshness.as_ref())?;
                let last_success = match &freshness {
                    Some(previous) => either(dict_get(previous, "lastSuccessAt")?, row.get("verifiedAt")).clone(),
                    None => row.get("verifiedAt").cloned().unwrap_or(Value::Null),
                };
                updated.insert("status".to_owned(), "stale".into());
                updated.insert("checkedAt".to_owned(), source.checked_at.clone());
                updated.insert("error".to_owned(), source.error.clone());
                updated.insert("lastSuccessAt".to_owned(), last_success);
                row.insert("freshness".to_owned(), Value::Dict(updated));
            }
        }
        let checked_at = self.now();
        let current_time = DateTime::fromisoformat(&checked_at)?.timestamp();
        for model in rows_mut(&mut ledger, false)? {
            if !equals(dict_get(model, "priceStatus")?, "verified") {
                continue;
            }
            let freshness = dict_get(model, "freshness")?.cloned();
            if dict_get(model, "stale")?.is_some_and(Value::truthy) {
                continue;
            }
            let status = match &freshness {
                Some(previous) => dict_get(previous, "status")?,
                None => None,
            };
            if equals(status, "stale") {
                continue;
            }
            let row = row_mut(model);
            let last_success = match &freshness {
                Some(previous) => either(dict_get(previous, "lastSuccessAt")?, row.get("verifiedAt")).clone(),
                None => row.get("verifiedAt").cloned().unwrap_or(Value::Null),
            };
            let (expired, message) = match verification_age(&last_success, current_time) {
                Ok(age) => (age > PRICE_MAX_AGE_SECONDS as f64, VERIFICATION_EXPIRED),
                Err(error)
                    if is_any(&error, &[Exc::AttributeError, Exc::TypeError, Exc::ValueError, Exc::OverflowError]) =>
                {
                    (true, VERIFICATION_INVALID)
                }
                Err(error) => return Err(error),
            };
            if expired {
                row.insert("stale".to_owned(), Value::Bool(true));
                let mut updated = spread(freshness.as_ref())?;
                updated.insert("status".to_owned(), "stale".into());
                updated.insert("error".to_owned(), message.into());
                updated.insert("lastSuccessAt".to_owned(), last_success);
                updated.insert("reason".to_owned(), "verification-age".into());
                row.insert("freshness".to_owned(), Value::Dict(updated));
            }
        }
        ledger.insert(
            "pricingFreshnessPolicy".to_owned(),
            pydict! { "maxAgeSeconds" => PRICE_MAX_AGE_SECONDS, "evaluatedAt" => checked_at },
        );
        Ok(Value::Dict(ledger))
    }

    /// Fetch and snapshot every billing-condition document a pricing source needs; any
    /// failure fails the whole price check.
    fn fetch_price_conditions(&self, source_id: &str) -> PyResult<ConditionDocuments> {
        let dependencies = self.pricing_dependencies(source_id);
        let hooks = self.hooks();
        let mut documents = ConditionDocuments::new();
        for dependency in &dependencies {
            let fetched = (|| -> PyResult<()> {
                let url = item(dependency, "url")?;
                let Some(address) = url.as_str() else {
                    // A fixed URL is a string; anything else fails as `retrieve` would.
                    return Err(sources::normalized_url(url)
                        .err()
                        .unwrap_or_else(|| PyErr::type_error("URL must be a string")));
                };
                let result = (hooks.fetch)(address, &self.allowed_hosts, None)?;
                self.save_snapshot(
                    &py_str(item(dependency, "id")?),
                    &result.body,
                    &Value::Int(DEFAULT_RESPONSE_BYTES),
                )?;
                documents.insert(
                    address.to_owned(),
                    ConditionDocument {
                        body: result.body,
                        content_type: result.content_type,
                        checked_at: self.now(),
                        final_url: result.final_url,
                    },
                );
                Ok(())
            })();
            if let Err(error) = fetched {
                return Err(PyErr::value(format!(
                    "Required billing-condition source {} failed: {}",
                    py_str(item(dependency, "id")?),
                    error.msg
                )));
            }
        }
        Ok(documents)
    }

    /// Apply a price check to the cached ledger. A parse failure (or a failed fetch) keeps
    /// the previous values and marks the source's rows stale, returning the reason.
    fn update_prices(&self, source: &Value, input: PriceInput<'_>) -> PyResult<Option<String>> {
        let Some(original) = dict_get(source, "pricingSource")?.filter(|value| !value.is_null()) else {
            return Ok(None);
        };
        let source_id = source.get_str("id");
        let hooks = self.hooks();
        let mut state = self.lock();
        let stale = self.stale_pricing(&state);
        let previous = self.ledger(&stale)?;
        let attempt = (|| -> PyResult<()> {
            let (result, documents) = match &input {
                PriceInput::Failed(message) if !message.is_empty() => return Err(PyErr::value(message.clone())),
                PriceInput::Failed(_) => return Err(PyErr::type_error("'NoneType' object is not subscriptable")),
                PriceInput::Fetched(result, documents) => (*result, *documents),
            };
            let updated =
                (hooks.parse_prices)(original, &result.body, &result.content_type, &previous, Some(documents))?;
            let text = Dump::new().ensure_ascii(false).dumps_strict(&updated)?;
            fsio::write_atomic(&self.cache.join("prices.json"), text.as_bytes())
        })();
        match attempt {
            Ok(()) => {
                self.emit(
                    &mut state,
                    "pricing-updated",
                    source_id,
                    "Official pricing parsed successfully; exact model identities and source conditions retained",
                );
                Ok(None)
            }
            Err(error) if is_any(&error, &[Exc::ValueError, Exc::KeyError, Exc::TypeError]) => {
                let message = prefix_chars(&error.msg, 300).to_owned();
                let mut affected = HashSet::new();
                let linked = dict_get(original, "modelIds")?.cloned().unwrap_or_else(|| pylist![]);
                for model_id in iterate(&linked)?.iter() {
                    affected.insert(hash_key(model_id)?);
                }
                let Value::Dict(mut previous) = previous else { unreachable!("the ledger is a dict") };
                for model in rows_mut(&mut previous, true)? {
                    if !affected.contains(&hash_key(identity(model)?)?) {
                        continue;
                    }
                    let row = row_mut(model);
                    let freshness = row.get("freshness").cloned();
                    let mut updated = spread(freshness.as_ref())?;
                    let checked_at = (hooks.now)();
                    let last_success = match &freshness {
                        Some(previous) => either(dict_get(previous, "lastSuccessAt")?, row.get("verifiedAt")).clone(),
                        None => row.get("verifiedAt").cloned().unwrap_or(Value::Null),
                    };
                    updated.insert("status".to_owned(), "stale".into());
                    updated.insert("checkedAt".to_owned(), checked_at.into());
                    updated.insert("error".to_owned(), message.clone().into());
                    updated.insert("lastSuccessAt".to_owned(), last_success);
                    row.insert("freshness".to_owned(), Value::Dict(updated));
                    row.insert("stale".to_owned(), Value::Bool(true));
                }
                let text = Dump::new().ensure_ascii(false).dumps_strict(&Value::Dict(previous))?;
                fsio::write_atomic(&self.cache.join("prices.json"), text.as_bytes())?;
                self.emit(
                    &mut state,
                    "pricing-stale",
                    source_id,
                    "Official pricing could not be parsed or retrieved; previous values remain explicitly stale",
                );
                Ok(Some(message))
            }
            Err(error) => Err(error),
        }
    }

    fn emit(&self, state: &mut State, event_type: &str, source_id: Option<&str>, message: &str) {
        state.event_id = int_add(&state.event_id, 1).unwrap_or(Value::Int(1));
        let event = pydict! {
            "id" => state.event_id.clone(),
            "type" => event_type,
            "sourceId" => source_id,
            "at" => self.now(),
            "message" => message,
        };
        state.events.push_back(event);
        while state.events.len() > EVENT_HISTORY {
            state.events.pop_front();
        }
        self.changed.notify_all();
    }

    /// A registry entry with its fixed condition documents and its state, both nested and
    /// spread at the top level.
    fn public_source(&self, state: &State, dependencies: &IndexMap<String, Vec<Value>>, source: &Value) -> Value {
        let id = source.get_str("id").unwrap_or_default();
        let mut record = Dict::new();
        for (key, value) in [
            ("status", Value::from("pending")),
            ("checkedAt", Value::Null),
            ("lastCheckedAt", Value::Null),
            ("lastSuccessAt", Value::Null),
            ("sha256", Value::Null),
            ("contentChanged", Value::Null),
            ("changeCount", Value::Int(0)),
            ("error", Value::Null),
        ] {
            record.insert(key.to_owned(), value);
        }
        if let Some(saved) = state.states.get(id) {
            for (key, value) in saved {
                record.insert(key.clone(), value.clone());
            }
        }
        let mut public = source.as_dict().cloned().unwrap_or_default();
        public.insert("conditionSources".to_owned(), Value::List(dependencies.get(id).cloned().unwrap_or_default()));
        public.insert("state".to_owned(), Value::Dict(record.clone()));
        for (key, value) in record {
            public.insert(key, value);
        }
        Value::Dict(public)
    }

    pub fn status(&self) -> Value {
        let state = self.lock();
        let records = || state.states.values();
        let positive = |value: &Value| match value {
            Value::Int(count) => *count > 0,
            Value::BigInt(count) => !count.starts_with('-'),
            Value::Float(count) => *count > 0.0,
            Value::Bool(count) => *count,
            _ => false,
        };
        let counts = pydict! {
            "total" => self.sources.len(),
            "checked" => records().filter(|s| s.get("lastCheckedAt").is_some_and(Value::truthy)).count(),
            "changed" => records().filter(|s| s.get("changeCount").is_some_and(positive)).count(),
            "errors" => records().filter(|s| equals(s.get("status"), "error")).count(),
        };
        let skip = state.events.len().saturating_sub(STATUS_EVENTS);
        pydict! {
            "service" => SERVICE_NAME,
            "running" => state.refresh.get("running").cloned().unwrap_or(Value::Bool(false)),
            "registryVersion" => self.registry_version.as_str(),
            "summary" => counts.clone(),
            "counts" => counts,
            "refresh" => Value::Dict(state.refresh.clone()),
            "monitor" => Value::Dict(state.monitor.clone()),
            "lastEventId" => state.event_id.clone(),
            "events" => Value::List(state.events.iter().skip(skip).cloned().collect()),
            "coverage" => pydict! {
                "benchmarkRecords" => self.coverage.len(),
                "withFixedSource" => self.coverage.len(),
                "modelRecords" => self.model_coverage.len(),
                "withModelSource" => self.with_model_source,
            },
        }
    }

    /// One page of the registry filtered by kind and a case-insensitive query. `offset` is
    /// a non-negative Python int (possibly beyond 64 bits); `limit` is within 1..=5000.
    pub fn listing(&self, kind: &str, query: &str, limit: i64, offset: &Value) -> Value {
        let kind = match kind {
            "price" | "prices" => "pricing",
            "benchmarks" => "benchmark",
            "reports" => "report",
            "releases" => "release",
            other => other,
        };
        let needle = text::lower(query);
        let state = self.lock();
        let dependencies = self.pricing_dependencies.read().unwrap_or_else(PoisonError::into_inner);
        let matching: Vec<usize> = (0..self.sources.len())
            .filter(|&index| {
                (kind.is_empty() || self.sources[index].get_str("kind") == Some(kind))
                    && (query.is_empty() || self.search_text[index].contains(&needle))
            })
            .collect();
        let start = match offset {
            Value::Int(offset) => usize::try_from(*offset).unwrap_or(usize::MAX),
            _ => usize::MAX,
        };
        let page: Vec<Value> = matching
            .iter()
            .skip(start)
            .take(usize::try_from(limit).unwrap_or(0))
            .map(|&index| self.public_source(&state, &dependencies, &self.sources[index]))
            .collect();
        pydict! {
            "sources" => Value::List(page),
            "total" => matching.len(),
            "offset" => offset.clone(),
            "limit" => limit,
            "registryVersion" => self.registry_version.as_str(),
        }
    }

    /// `GET /api/coverage`, encoded once: the registry is fixed for the service's lifetime.
    pub fn coverage_body(&self) -> PyResult<&[u8]> {
        if let Some(body) = self.coverage_body.get() {
            return Ok(body);
        }
        let document = pydict! {
            "schemaVersion" => 1,
            "benchmarks" => Value::List(self.coverage.clone()),
            "models" => Value::List(self.model_coverage.clone()),
            "registryVersion" => self.registry_version.as_str(),
        };
        let body = Dump::new().ensure_ascii(false).dumps_strict(&document)?.into_bytes();
        Ok(self.coverage_body.get_or_init(|| body))
    }

    /// `data/live/source-registry.json` as `--write-registry` writes it.
    pub fn registry_document(&self) -> Value {
        pydict! {
            "schemaVersion" => 1,
            "registryVersion" => self.registry_version.as_str(),
            "benchmarkCount" => self.coverage.len(),
            "sources" => Value::List(self.sources.clone()),
            "benchmarks" => Value::List(self.coverage.clone()),
            "models" => Value::List(self.model_coverage.clone()),
        }
    }

    /// The source IDs a refresh or monitor request selects: explicit registry IDs, or every
    /// source of a scope. Nothing outside the fixed registry can be named.
    pub fn select(&self, data: &Dict) -> PyResult<Vec<String>> {
        let ids = match data.get("sourceIds") {
            None | Some(Value::Null) => None,
            Some(Value::List(ids)) if ids.iter().all(|id| matches!(id, Value::Str(_))) => Some(ids),
            Some(_) => return Err(PyErr::value("sourceIds must be a list of fixed registry IDs")),
        };
        if let Some(ids) = ids
            && !ids.is_empty()
        {
            let names: Vec<&str> = ids.iter().filter_map(Value::as_str).collect();
            if names.len() > MAX_SELECTED_IDS || names.iter().any(|id| !self.by_id.contains_key(*id)) {
                return Err(PyErr::value("Unknown source ID or too many source IDs"));
            }
            let mut seen = HashSet::new();
            return Ok(names.into_iter().filter(|id| seen.insert(*id)).map(str::to_owned).collect());
        }
        let scope = data.get("scope").cloned().unwrap_or_else(|| Value::from("all"));
        let wanted = match hash_key(&scope)? {
            HashKey::Str(scope) => SCOPES.iter().find(|(name, _)| *name == scope).map(|(_, kind)| *kind),
            _ => None,
        };
        let Some(kind) = wanted else {
            return Err(PyErr::value("Unknown source scope"));
        };
        Ok(self
            .sources
            .iter()
            .filter(|source| kind.is_none() || source.get_str("kind") == kind)
            .filter_map(|source| source.get_str("id").map(str::to_owned))
            .collect())
    }

    /// Start a refresh job over registered sources unless one is running.
    pub fn start_refresh(self: &Arc<Self>, ids: Vec<String>) -> PyResult<Value> {
        let mut state = self.lock();
        if state.refresh.get("running").is_some_and(Value::truthy) {
            let mut reply = Dict::new();
            reply.insert("accepted".to_owned(), Value::Bool(false));
            reply.insert("reason".to_owned(), "A refresh is already running".into());
            reply.extend(state.refresh.iter().map(|(key, value)| (key.clone(), value.clone())));
            return Ok(Value::Dict(reply));
        }
        if ids.is_empty() {
            return Err(PyErr::value("No registered sources in the selected scope"));
        }
        let job_id =
            sha256_hex(format!("{}:{}", unix_time_ns(), text::repr_str_list(&ids)).as_bytes())[..16].to_owned();
        let count = ids.len();
        let refresh = entries(pydict! {
            "running" => true,
            "queued" => count,
            "completed" => 0,
            "total" => count,
            "jobId" => job_id,
            "startedAt" => self.now(),
        });
        state.refresh = refresh;
        self.emit(&mut state, "refresh-started", None, &format!("Checking {count} fixed sources"));
        let service = Arc::clone(self);
        spawn("source-refresh", move || service.run_refresh(ids))?;
        let mut reply = Dict::new();
        reply.insert("accepted".to_owned(), Value::Bool(true));
        reply.extend(state.refresh.iter().map(|(key, value)| (key.clone(), value.clone())));
        Ok(Value::Dict(reply))
    }

    /// Check one source: fetch it, snapshot it, update prices for pricing sources and
    /// record the outcome. A failure keeps the last successful snapshot and hash.
    fn refresh_one(&self, source_id: &str) -> PyResult<()> {
        let previous = {
            let mut state = self.lock();
            let previous = state.states.get(source_id).cloned().unwrap_or_default();
            let mut checking = previous.clone();
            checking.insert("status".to_owned(), "checking".into());
            checking.insert("error".to_owned(), Value::Null);
            state.states.insert(source_id.to_owned(), checking);
            previous
        };
        let source = &self.sources[self.by_id[source_id]];
        match self.check_source(source_id, source, &previous) {
            Ok(()) => Ok(()),
            Err(error) => self.record_failure(source_id, source, previous, &error),
        }
    }

    fn check_source(&self, source_id: &str, source: &Value, previous: &Dict) -> PyResult<()> {
        let declared = dict_get(source, "maxBytes")?;
        let maximum = declared.cloned().unwrap_or(Value::Int(DEFAULT_RESPONSE_BYTES));
        let fetch = self.hooks().fetch;
        let result = fetch(str_item(source, "url")?, &self.allowed_hosts, declared.and_then(Value::as_int))?;
        let digest = sha256_hex(&result.body);
        let first = !previous.get("sha256").is_some_and(Value::truthy);
        let changed = !first && previous.get("sha256").is_none_or(|saved| *saved != Value::Str(digest.clone()));
        self.save_snapshot(source_id, &result.body, &maximum)?;
        let priced = match self.fetch_price_conditions(source_id) {
            Err(error) if error.exc.is_a(Exc::ValueError) => self.update_prices(source, PriceInput::Failed(error.msg)),
            Err(error) => Err(error),
            Ok(documents) => self.update_prices(source, PriceInput::Fetched(&result, &documents)),
        };
        let pricing_error = match priced {
            Ok(message) => message,
            Err(error) if is_any(&error, &[Exc::OSError, Exc::ValueError]) => {
                let message = format!("Pricing cache update failed: {}", error.msg);
                let mut state = self.lock();
                self.emit(&mut state, "pricing-stale", Some(source_id), prefix_chars(&message, 300));
                Some(message)
            }
            Err(error) => return Err(error),
        };
        let checked = self.now();
        let count = previous.get("changeCount").cloned().unwrap_or(Value::Int(0));
        let count = int_add(&count, i64::from(changed)).ok_or_else(|| {
            PyErr::type_error(format!("unsupported operand type(s) for +: '{}' and 'int'", count.type_name()))
        })?;
        let mut record = previous.clone();
        for (key, value) in [
            ("status", Value::from(if changed { "changed" } else { "unchanged" })),
            ("checkedAt", Value::from(checked.as_str())),
            ("lastCheckedAt", Value::from(checked.as_str())),
            ("lastSuccessAt", Value::from(checked.as_str())),
            ("sha256", Value::from(digest)),
            ("bytes", Value::from(result.body.len())),
            ("contentType", Value::from(result.content_type.as_str())),
            ("finalUrl", Value::from(result.final_url.as_str())),
            ("httpStatus", Value::Int(result.http_status)),
            ("firstCheck", Value::Bool(first)),
            ("contentChanged", Value::Bool(changed)),
            ("changeCount", count),
            ("error", Value::Null),
        ] {
            record.insert(key.to_owned(), value);
        }
        if changed {
            record.insert("lastChangedAt".to_owned(), Value::from(checked.as_str()));
        }
        if source.get_str("kind") == Some("pricing") {
            let stale = pricing_error.as_deref().is_some_and(|message| !message.is_empty());
            record.insert("pricingStatus".to_owned(), Value::from(if stale { "stale" } else { "fresh" }));
            record.insert("pricingError".to_owned(), Value::from(pricing_error));
        }
        let (event_type, message) = if first {
            ("baseline", "First successful source baseline recorded")
        } else if changed {
            ("changed", "Source bytes changed; review is required before changing benchmark/pricing data")
        } else {
            ("unchanged", "Source bytes unchanged")
        };
        let mut state = self.lock();
        state.states.insert(source_id.to_owned(), record);
        self.emit(&mut state, event_type, Some(source_id), message);
        Ok(())
    }

    fn record_failure(&self, source_id: &str, source: &Value, previous: Dict, error: &PyErr) -> PyResult<()> {
        let checked = self.now();
        match self.update_prices(source, PriceInput::Failed(error.msg.clone())) {
            Err(failure) if !is_any(&failure, &[Exc::OSError, Exc::ValueError]) => return Err(failure),
            _ => {}
        }
        let message = prefix_chars(&error.msg, 300);
        let mut record = previous;
        for (key, value) in [
            ("status", Value::from("error")),
            ("checkedAt", Value::from(checked.as_str())),
            ("lastCheckedAt", Value::from(checked.as_str())),
            ("contentChanged", Value::Null),
            ("error", Value::from(message)),
        ] {
            record.insert(key.to_owned(), value);
        }
        if source.get_str("kind") == Some("pricing") {
            record.insert("pricingStatus".to_owned(), "stale".into());
            record.insert("pricingError".to_owned(), message.into());
        }
        let mut state = self.lock();
        state.states.insert(source_id.to_owned(), record);
        self.emit(&mut state, "error", Some(source_id), message);
        Ok(())
    }

    /// The refresh job: check every source on the worker pool, saving progress every ten
    /// completions, then record completion. An unexpected error stops the progress count;
    /// the remaining checks still run, as a thread pool's shutdown waits for them.
    fn run_refresh(self: Arc<Self>, ids: Vec<String>) {
        let failure = self.run_checks(&ids).err();
        let finished = {
            let mut state = self.lock();
            state.refresh.insert("running".to_owned(), Value::Bool(false));
            state.refresh.insert("finishedAt".to_owned(), self.now().into());
            let saved = match self.save_state(&state) {
                Err(error) if error.exc.is_a(Exc::OSError) => {
                    self.emit(&mut state, "error", None, &format!("Could not persist source cache: {}", error.msg));
                    Ok(())
                }
                other => other,
            };
            if saved.is_ok() {
                let completed = state.refresh.get("completed").map(py_str).unwrap_or_default();
                self.emit(&mut state, "refresh-completed", None, &format!("Checked {completed} sources"));
            }
            saved
        };
        if let Some(error) = finished.err().or(failure) {
            report_thread_exception("source-refresh", &error);
        }
    }

    fn run_checks(self: &Arc<Self>, ids: &[String]) -> PyResult<()> {
        let queue = Arc::new(Mutex::new(ids.iter().cloned().collect::<VecDeque<String>>()));
        let (sender, receiver) = mpsc::channel::<PyResult<()>>();
        let mut workers = Vec::new();
        for index in 0..self.workers.min(ids.len()) {
            let service = Arc::clone(self);
            let queue = Arc::clone(&queue);
            let sender = sender.clone();
            let worker = spawn(&format!("source-fetch_{index}"), move || {
                loop {
                    let next = queue.lock().unwrap_or_else(PoisonError::into_inner).pop_front();
                    let Some(id) = next else { break };
                    let _ = sender.send(service.refresh_one(&id));
                }
            });
            match worker {
                Ok(worker) => workers.push(worker),
                Err(error) if workers.is_empty() => return Err(error),
                Err(_) => break,
            }
        }
        drop(sender);
        let mut failure = None;
        for outcome in receiver {
            if failure.is_some() {
                continue;
            }
            if let Err(error) = outcome {
                failure = Some(error);
                continue;
            }
            let mut state = self.lock();
            let completed = state.refresh.get("completed").and_then(Value::as_int).unwrap_or(0) + 1;
            let total = state.refresh.get("total").and_then(Value::as_int).unwrap_or(0);
            state.refresh.insert("completed".to_owned(), Value::Int(completed));
            state.refresh.insert("queued".to_owned(), Value::Int(total - completed));
            if completed % 10 == 0 {
                match self.save_state(&state) {
                    Ok(()) => {}
                    Err(error) if error.exc.is_a(Exc::OSError) => {
                        self.emit(&mut state, "error", None, &format!("Could not persist source cache: {}", error.msg));
                    }
                    Err(error) => failure = Some(error),
                }
            }
        }
        for worker in workers {
            let _ = worker.join();
        }
        failure.map_or(Ok(()), Err)
    }

    /// Enable or stop monitoring of a selection at a fixed interval.
    pub fn set_monitor(&self, data: &Dict) -> PyResult<Value> {
        let Some(&Value::Bool(enabled)) = data.get("enabled") else {
            return Err(PyErr::value("enabled must be a boolean"));
        };
        let interval = data.get("intervalSeconds").cloned().unwrap_or(Value::Int(900));
        let (seconds, whole) = match interval {
            Value::Int(seconds) if (60..=86_400).contains(&seconds) => (seconds as f64, seconds),
            Value::Float(seconds) if (60.0..=86_400.0).contains(&seconds) => (seconds, seconds.trunc() as i64),
            _ => return Err(PyErr::value("intervalSeconds must be between 60 and 86400")),
        };
        let ids = self.select(data)?;
        if ids.len() > 100 && seconds < 900.0 {
            return Err(PyErr::value("Monitoring over 100 sources requires an interval of at least 900 seconds"));
        }
        let mut state = self.lock();
        let next_run = if enabled { Value::from(isoformat_after(seconds)) } else { Value::Null };
        let monitor = entries(pydict! {
            "enabled" => enabled,
            "intervalSeconds" => whole,
            "sourceIds" => ids,
            "nextRunAt" => next_run,
        });
        state.monitor = monitor;
        let message = if enabled { "Source monitoring enabled" } else { "Source monitoring stopped" };
        self.emit(&mut state, "monitor", None, message);
        Ok(Value::Dict(state.monitor.clone()))
    }

    /// One pass of the event stream: the events after `after`, or, when none is pending,
    /// an empty list once an event arrives or `timeout` passes.
    pub fn events_after(&self, after: &Value, timeout: Duration) -> Vec<Value> {
        let state = self.lock();
        let entries: Vec<Value> = state
            .events
            .iter()
            .filter(|event| event.get("id").is_some_and(|id| py_lt(after, id).unwrap_or(false)))
            .cloned()
            .collect();
        if entries.is_empty() {
            drop(self.wait(state, timeout));
        }
        entries
    }
}

impl Drop for SourceService {
    fn drop(&mut self) {
        self.stop.set();
    }
}

fn initial_refresh() -> Dict {
    entries(pydict! { "running" => false, "queued" => 0, "completed" => 0, "total" => 0, "jobId" => Value::Null })
}

fn initial_monitor() -> Dict {
    entries(pydict! {
        "enabled" => false,
        "intervalSeconds" => 900,
        "nextRunAt" => Value::Null,
        "sourceIds" => pylist![],
    })
}

/// The monitor's scheduler: once a second, start a refresh of the monitored sources when
/// their interval has passed and no refresh is running. An error ends monitoring, as an
/// exception ended the Python thread.
fn schedule(service: &Weak<SourceService>, stop: &StopSignal) {
    while !stop.wait(Duration::from_secs(1)) {
        let Some(service) = service.upgrade() else { return };
        let due = {
            let mut state = service.lock();
            if !state.monitor.get("enabled").is_some_and(Value::truthy)
                || state.refresh.get("running").is_some_and(Value::truthy)
            {
                continue;
            }
            let next_run = state.monitor.get("nextRunAt").and_then(Value::as_str).unwrap_or_default();
            match DateTime::fromisoformat(next_run) {
                Ok(next_run) if next_run.timestamp() > unix_time() => continue,
                Ok(_) => {
                    let ids: Vec<String> = state
                        .monitor
                        .get("sourceIds")
                        .and_then(Value::as_list)
                        .map(|ids| ids.iter().filter_map(Value::as_str).map(str::to_owned).collect())
                        .unwrap_or_default();
                    let interval = state.monitor.get("intervalSeconds").and_then(Value::as_int).unwrap_or(900);
                    state.monitor.insert("nextRunAt".to_owned(), isoformat_after(interval as f64).into());
                    Ok(ids)
                }
                Err(error) => Err(error),
            }
        };
        if let Err(error) = due.and_then(|ids| service.start_refresh(ids)) {
            report_thread_exception("source-monitor", &error);
            return;
        }
    }
}
