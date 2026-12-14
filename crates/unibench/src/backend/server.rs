//! The loopback HTTP boundary that replaced `make_handler` and `LocalHTTPServer` in
//! `backend/service.py`, and the `unibench serve` command that replaced its `main()`.
//!
//! The server speaks HTTP/1.0 exactly as CPython 3.13's `http.server` did for this service:
//! one request per connection, the same request-line and header limits, the same error
//! pages, statuses and reason phrases, and the same access log (only 5xx lines). Each
//! connection gets its own thread and CPython's socket timeout model: 30 seconds for each
//! receive and for each whole send, ten once a POST starts reading its body. Routes, trust checks and the JSON bodies are those of the Python handler:
//! a request must carry a loopback `Host` header, may carry only a same-origin `Origin`,
//! and a cross-site mutation is refused.
//!
//! Deviations from the Python service, all outside the HTTP contract:
//! - the `Server` header is `UniBenchLocal/1` without the Python version suffix;
//! - a request that fails unexpectedly is reported on stderr with its exception line but
//!   no Python traceback frames;
//! - on Ctrl-C the service stops at once, abandoning queued refresh fetches that Python's
//!   interpreter shutdown would have drained;
//! - a lone surrogate escape in request JSON decodes to U+FFFD (see `py::json`).

use crate::args::{Kind, Opt, Spec};
use crate::backend::advisory::{self, Catalog};
use crate::backend::service::{Options, SERVICE_JSON_DEPTH, SERVICE_NAME, SourceService, THREAD_STACK};
use crate::fsio;
use crate::pipeline::{self, exception_name};
use crate::py::httpmsg::{self, BufferedReader, HeaderLimit, Headers, MAX_LINE, status_text};
use crate::py::int::{clamp_to, is_negative, parse_int};
use crate::py::json::{self, Dump, Value};
use crate::py::obj::py_str;
use crate::py::text::{prefix_chars, repr_str, split_ws};
use crate::py::url::{parse_qs, unquote, urlsplit};
use crate::py::{Exc, PyErr, PyResult, mimetypes};
use crate::{pydict, pylist};
use indexmap::IndexMap;
use std::cell::Cell;
use std::ffi::OsStr;
use std::fs::File;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::os::fd::AsRawFd;
use std::path::Path;
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, PoisonError, RwLock};
use std::thread;
use std::time::{Duration, Instant};

/// The port the development proxy targets; its `Host` header is accepted on any port.
pub const DEFAULT_PORT: u16 = 4317;
/// `server_version` of the Python handler.
const SERVER_VERSION: &str = "UniBenchLocal/1";
/// `default_request_version` of `BaseHTTPRequestHandler`.
const HTTP_0_9: &str = "HTTP/0.9";
/// `LocalHTTPServer.get_request` sets this on every accepted connection.
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(30);
/// A POST reads its body, and writes its response, within this.
const POST_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_BODY_BYTES: i64 = 131_072;
/// How long one event-stream response stays open, and how long it waits between
/// heartbeats when no event arrives.
const EVENT_STREAM_SECONDS: Duration = Duration::from_secs(25);
const EVENT_WAIT: Duration = Duration::from_secs(5);
/// `shutil.copyfileobj`-sized chunks for static files.
const STATIC_CHUNK: usize = 65_536;
/// The accept loop's poll interval under `unibench serve` (`serve_forever(poll_interval=.5)`).
pub const POLL_INTERVAL: Duration = Duration::from_millis(500);
/// Request keys `/api/refresh` and `/api/monitor` accept.
const SETTINGS_KEYS: [&str; 4] = ["sourceIds", "scope", "enabled", "intervalSeconds"];
const MISSING_BUILD: &str = "Production build missing. Run npm run build, or use npm run dev.";

/// `http.server.DEFAULT_ERROR_MESSAGE` (CPython 3.13), filled by [`error_page`].
const ERROR_PAGE: [&str; 4] = [
    "<!DOCTYPE HTML>\n<html lang=\"en\">\n    <head>\n        <meta charset=\"utf-8\">\n        <title>Error response</title>\n    </head>\n    <body>\n        <h1>Error response</h1>\n        <p>Error code: ",
    "</p>\n        <p>Message: ",
    ".</p>\n        <p>Error code explanation: ",
    ".</p>\n    </body>\n</html>\n",
];

/// Loads the advisory evidence catalog for a POST to an advisory route.
pub type EvidenceLoader = dyn Fn(&Path) -> PyResult<Catalog> + Send + Sync;

/// Set by the `serve` command's SIGINT handler; the accept loop returns when it sees it.
static INTERRUPTED: AtomicBool = AtomicBool::new(false);

/// What every connection thread needs.
struct Shared {
    service: Arc<SourceService>,
    port: u16,
    evidence: RwLock<Arc<EvidenceLoader>>,
}

impl Shared {
    fn evidence_catalog(&self) -> PyResult<Catalog> {
        let loader = Arc::clone(&self.evidence.read().unwrap_or_else(PoisonError::into_inner));
        loader(self.service.root().as_path())
    }
}

/// `LocalHTTPServer`: a listening socket on 127.0.0.1 (address reuse, a backlog of 128)
/// whose accept loop hands each connection to a new thread.
pub struct Server {
    listener: TcpListener,
    shared: Arc<Shared>,
    shutdown_request: AtomicBool,
    serving: Mutex<bool>,
    stopped: Condvar,
}

impl Server {
    /// Bind 127.0.0.1:`port` (0 picks a free port) for `service`.
    pub fn bind(port: u16, service: Arc<SourceService>) -> PyResult<Server> {
        let os_error = |error: io::Error| PyErr::os(fsio::os_error_message(&error, None));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).map_err(os_error)?;
        let port = listener.local_addr().map_err(os_error)?.port();
        // Readiness comes from poll(); a connection that vanishes before accept() must not
        // block the loop.
        listener.set_nonblocking(true).map_err(os_error)?;
        let loader: Arc<EvidenceLoader> = Arc::new(advisory::load_evidence_catalog);
        Ok(Server {
            listener,
            shared: Arc::new(Shared { service, port, evidence: RwLock::new(loader) }),
            shutdown_request: AtomicBool::new(false),
            serving: Mutex::new(false),
            stopped: Condvar::new(),
        })
    }

    /// The bound port (`server.server_port`).
    pub fn port(&self) -> u16 {
        self.shared.port
    }

    pub fn service(&self) -> &Arc<SourceService> {
        &self.shared.service
    }

    /// Replace how advisory routes load the evidence catalog (tests use this to make the
    /// catalog unavailable, as the Python tests patched `load_evidence_catalog`).
    pub fn set_evidence_loader(&self, loader: impl Fn(&Path) -> PyResult<Catalog> + Send + Sync + 'static) {
        *self.shared.evidence.write().unwrap_or_else(PoisonError::into_inner) = Arc::new(loader);
    }

    /// `serve_forever(poll_interval)`: accept connections until [`Server::shutdown`] (or,
    /// under `unibench serve`, Ctrl-C).
    pub fn serve_forever(&self, poll_interval: Duration) {
        *self.serving.lock().unwrap_or_else(PoisonError::into_inner) = true;
        while !self.shutdown_request.load(Ordering::SeqCst) && !INTERRUPTED.load(Ordering::SeqCst) {
            let ready = readable(&self.listener, poll_interval);
            if self.shutdown_request.load(Ordering::SeqCst) {
                break;
            }
            if !ready {
                continue;
            }
            match self.listener.accept() {
                Ok((stream, peer)) => self.process_request(stream, peer),
                // `get_request` failures are ignored. Out of descriptors, the pending
                // connection stays ready; pause briefly instead of spinning on it.
                Err(error) if matches!(error.raw_os_error(), Some(libc::EMFILE | libc::ENFILE)) => {
                    thread::sleep(Duration::from_millis(10));
                }
                Err(_) => {}
            }
        }
        self.shutdown_request.store(false, Ordering::SeqCst);
        *self.serving.lock().unwrap_or_else(PoisonError::into_inner) = false;
        self.stopped.notify_all();
    }

    /// Stop the accept loop and wait for it to return. Connections already accepted finish
    /// on their own threads. Called before the loop starts, it makes the loop return at once.
    pub fn shutdown(&self) {
        self.shutdown_request.store(true, Ordering::SeqCst);
        let mut serving = self.serving.lock().unwrap_or_else(PoisonError::into_inner);
        while *serving {
            serving = self.stopped.wait(serving).unwrap_or_else(PoisonError::into_inner);
        }
    }

    /// `ThreadingMixIn.process_request`: a thread per connection.
    fn process_request(&self, stream: TcpStream, peer: SocketAddr) {
        let shared = Arc::clone(&self.shared);
        let spawned = thread::Builder::new()
            .name("http-request".to_owned())
            .stack_size(THREAD_STACK)
            .spawn(move || serve_connection(&shared, stream, peer));
        if spawned.is_err() {
            report_error(peer, &PyErr::new(Exc::RuntimeError, "can't start new thread"));
        }
    }
}

/// Wait up to `timeout` for a pending connection.
fn readable(listener: &TcpListener, timeout: Duration) -> bool {
    let mut descriptor = libc::pollfd { fd: listener.as_raw_fd(), events: libc::POLLIN, revents: 0 };
    let milliseconds = libc::c_int::try_from(timeout.as_millis()).unwrap_or(libc::c_int::MAX);
    // SAFETY: one valid pollfd, owned by this frame for the duration of the call.
    unsafe { libc::poll(&mut descriptor, 1, milliseconds) > 0 }
}

/// An accepted socket with CPython's timeout model (`settimeout`): the descriptor is
/// non-blocking and every operation first waits for readiness with `poll()`, so the timeout
/// bounds each receive and the whole of each `sendall`.
struct Connection {
    stream: TcpStream,
    timeout: Cell<Duration>,
}

impl Connection {
    /// `get_request`'s `connection.settimeout(30)`.
    fn new(stream: TcpStream) -> io::Result<Connection> {
        stream.set_nonblocking(true)?;
        Ok(Connection { stream, timeout: Cell::new(CONNECTION_TIMEOUT) })
    }

    fn set_timeout(&self, timeout: Duration) {
        self.timeout.set(timeout);
    }

    /// Wait until the socket is ready for `events`, or fail with a timeout at `deadline`.
    fn ready(&self, events: libc::c_short, deadline: Instant) -> io::Result<()> {
        loop {
            let now = Instant::now();
            if now > deadline {
                return Err(timed_out());
            }
            // `internal_select` rounds the remaining interval up to whole milliseconds.
            let remaining = (deadline - now).as_nanos().div_ceil(1_000_000);
            let milliseconds = libc::c_int::try_from(remaining).unwrap_or(libc::c_int::MAX);
            let mut descriptor = libc::pollfd { fd: self.stream.as_raw_fd(), events, revents: 0 };
            // SAFETY: one valid pollfd, owned by this frame for the duration of the call.
            match unsafe { libc::poll(&mut descriptor, 1, milliseconds) } {
                0 => return Err(timed_out()),
                ready if ready > 0 => return Ok(()),
                _ => {
                    let error = io::Error::last_os_error();
                    if error.kind() != io::ErrorKind::Interrupted {
                        return Err(error);
                    }
                }
            }
        }
    }

    /// `sock.sendall(data)`.
    fn sendall(&self, mut data: &[u8]) -> io::Result<()> {
        let deadline = Instant::now() + self.timeout.get();
        while !data.is_empty() {
            self.ready(libc::POLLOUT, deadline)?;
            match (&self.stream).write(data) {
                Ok(0) => return Err(io::ErrorKind::WriteZero.into()),
                Ok(sent) => data = &data[sent..],
                // A readiness report can be stale; wait again.
                Err(error) if matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted) => {}
                Err(error) => return Err(error),
            }
        }
        Ok(())
    }
}

/// `sock.recv_into(buffer)` for the request reader.
impl Read for &Connection {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let deadline = Instant::now() + self.timeout.get();
        loop {
            self.ready(libc::POLLIN, deadline)?;
            match (&self.stream).read(buffer) {
                Err(error) if matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted) => {}
                other => return other,
            }
        }
    }
}

/// The error a socket operation reports when its timeout passes.
fn timed_out() -> io::Error {
    io::Error::new(io::ErrorKind::TimedOut, "timed out")
}

/// One connection: handle its request, report an unexpected failure the way
/// `socketserver.handle_error` did, then `shutdown_request` (half-close, then close).
fn serve_connection(shared: &Shared, stream: TcpStream, peer: SocketAddr) {
    let connection = match Connection::new(stream) {
        Ok(connection) => connection,
        Err(error) => return report_error(peer, &socket_error(error)),
    };
    let outcome = Handler::new(shared, &connection, peer).handle();
    if let Err(error) = outcome {
        report_error(peer, &error);
    }
    let _ = connection.stream.shutdown(Shutdown::Write);
}

/// `socketserver.BaseServer.handle_error`, without the traceback frames.
fn report_error(peer: SocketAddr, error: &PyErr) {
    let name = exception_name(error);
    let line = if error.msg.is_empty() { name.to_owned() } else { format!("{name}: {}", error.msg) };
    let rule = "-".repeat(40);
    let _ = write!(
        io::stderr().lock(),
        "{rule}\nException occurred during processing of request from ('{}', {})\n{line}\n{rule}\n",
        peer.ip(),
        peer.port()
    );
}

/// A socket failure as Python's socket layer raises it: a timeout is `TimeoutError('timed
/// out')`, anything else an `OSError` whose errno picks the subclass.
fn socket_error(error: io::Error) -> PyErr {
    match error.raw_os_error() {
        Some(libc::ETIMEDOUT) => PyErr::new(Exc::TimeoutError, fsio::os_error_message(&error, None)),
        Some(_) => PyErr::os(fsio::os_error_message(&error, None)),
        None if error.kind() == io::ErrorKind::TimedOut => PyErr::new(Exc::TimeoutError, "timed out"),
        None => PyErr::os(error.to_string()),
    }
}

/// `{"error": message}`.
fn error_body(message: &str) -> Value {
    pydict! { "error" => message }
}

/// `params.get(key, [default])[0]` for a `parse_qs` result.
fn first<'a>(params: &'a IndexMap<String, Vec<String>>, key: &str) -> Option<&'a str> {
    params.get(key).and_then(|values| values.first()).map(String::as_str)
}

/// `str.encode('latin-1', 'strict')`.
fn latin1_encode(text: &str) -> PyResult<Vec<u8>> {
    text.chars()
        .enumerate()
        .map(|(position, c)| {
            u8::try_from(u32::from(c)).map_err(|_| {
                let code = u32::from(c);
                let shown = if code <= 0xffff { format!("'\\u{code:04x}'") } else { format!("'\\U{code:08x}'") };
                PyErr::new(
                    Exc::UnicodeEncodeError,
                    format!("'latin-1' codec can't encode character {shown} in position {position}: ordinal not in range(256)"),
                )
            })
        })
        .collect()
}

/// `html.escape(text, quote=False)`.
fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// `DEFAULT_ERROR_MESSAGE % {code, message, explain}` with both texts escaped.
fn error_page(code: u16, message: &str, explain: &str) -> String {
    let [head, after_code, after_message, tail] = ERROR_PAGE;
    format!("{head}{code}{after_code}{}{after_message}{code} - {}{tail}", html_escape(message), html_escape(explain))
}

/// The `HTTP/x.y` version of a request line's last word: `None` when it is malformed (bad
/// prefix, not exactly two dot-separated components, a component that is empty, longer than
/// ten characters or not plain ASCII digits); otherwise the major version and the text
/// after the slash.
fn http_version(version: &str) -> Option<(u64, &str)> {
    let base = version.strip_prefix("HTTP/")?;
    let components: Vec<&str> = base.split('.').collect();
    let [major, minor] = components[..] else { return None };
    // `str.isdigit()` also admits superscript digits, which `int()` then rejects: either way
    // the version is malformed.
    let valid = |component: &str| {
        !component.is_empty() && component.len() <= 10 && component.bytes().all(|b| b.is_ascii_digit())
    };
    if !valid(major) || !valid(minor) {
        return None;
    }
    Some((major.parse().ok()?, base))
}

/// `log_message`'s character translation: C0 and C1 controls as `\xNN`, backslashes doubled.
fn escape_log(message: &str) -> String {
    let mut out = String::with_capacity(message.len());
    for c in message.chars() {
        match u32::from(c) {
            code @ (0x00..=0x1f | 0x7f..=0x9f) => out.push_str(&format!("\\x{code:02x}")),
            _ if c == '\\' => out.push_str("\\\\"),
            _ => out.push(c),
        }
    }
    out
}

/// `PurePosixPath(path).suffix != ''`: the final component has a dot that is neither its
/// first nor its last character.
fn has_suffix(name: &str) -> bool {
    name.rfind('.').is_some_and(|dot| dot > 0 && dot + 1 < name.len())
}

/// One request, as `BaseHTTPRequestHandler` and the service's `Handler` processed it.
struct Handler<'a> {
    shared: &'a Shared,
    connection: &'a Connection,
    rfile: BufferedReader<&'a Connection>,
    peer: SocketAddr,
    requestline: String,
    request_version: String,
    /// `None` until the request line names one (and after a malformed first line).
    command: Option<String>,
    path: String,
    /// `None` for an HTTP/0.9 request, which carries no headers (`self.headers = {}`).
    headers: Option<Headers>,
    headers_buffer: Vec<u8>,
}

impl<'a> Handler<'a> {
    fn new(shared: &'a Shared, connection: &'a Connection, peer: SocketAddr) -> Self {
        Handler {
            shared,
            connection,
            rfile: BufferedReader::new(connection),
            peer,
            requestline: String::new(),
            request_version: HTTP_0_9.to_owned(),
            command: None,
            path: String::new(),
            headers: None,
            headers_buffer: Vec::new(),
        }
    }

    /// `handle()` for a server that closes every connection after one request. A timeout
    /// anywhere discards the connection quietly (`log_error` prints nothing here).
    fn handle(&mut self) -> PyResult<()> {
        match self.handle_one_request() {
            Err(error) if error.exc.is_a(Exc::TimeoutError) => Ok(()),
            other => other,
        }
    }

    fn handle_one_request(&mut self) -> PyResult<()> {
        let raw = self.rfile.readline(MAX_LINE + 1).map_err(socket_error)?;
        if raw.len() > MAX_LINE {
            self.requestline.clear();
            self.request_version.clear();
            self.command = Some(String::new());
            return self.send_error(414, None, None);
        }
        if raw.is_empty() || !self.parse_request(&raw)? {
            return Ok(());
        }
        match self.command.as_deref() {
            Some("GET") => self.do_get(),
            Some("POST") => self.do_post(),
            command => {
                let message = format!("Unsupported method ({})", repr_str(command.unwrap_or_default()));
                self.send_error(501, Some(message), None)
            }
        }
    }

    /// `parse_request`: false when the request was answered with an error, or ignored.
    fn parse_request(&mut self, raw: &[u8]) -> PyResult<bool> {
        self.command = None;
        self.request_version = HTTP_0_9.to_owned();
        self.requestline = httpmsg::latin1(raw).trim_end_matches(['\r', '\n']).to_owned();
        let requestline = self.requestline.clone();
        let words = split_ws(&requestline);
        if words.is_empty() {
            return Ok(false);
        }
        if words.len() >= 3 {
            let version = words[words.len() - 1];
            let Some((major, base)) = http_version(version) else {
                // The error goes out with a status line and headers.
                self.request_version.clear();
                self.send_error(400, Some(format!("Bad request version ({})", repr_str(version))), None)?;
                return Ok(false);
            };
            self.request_version = version.to_owned();
            if major >= 2 {
                self.send_error(505, Some(format!("Invalid HTTP version ({base})")), None)?;
                return Ok(false);
            }
        }
        if !(2..=3).contains(&words.len()) {
            self.request_version.clear();
            self.send_error(400, Some(format!("Bad request syntax ({})", repr_str(&requestline))), None)?;
            return Ok(false);
        }
        let (command, path) = (words[0], words[1]);
        let http_0_9 = words.len() == 2;
        if http_0_9 && command != "GET" {
            self.request_version.clear();
            self.send_error(400, Some(format!("Bad HTTP/0.9 request type ({})", repr_str(command))), None)?;
            return Ok(false);
        }
        self.command = Some(command.to_owned());
        // gh-87389: a path starting with '//' is reduced to a single slash.
        self.path = if path.starts_with("//") { format!("/{}", path.trim_start_matches('/')) } else { path.to_owned() };
        if http_0_9 {
            self.headers = None;
            return Ok(true);
        }
        match httpmsg::read_header_lines(&mut self.rfile).map_err(socket_error)? {
            Ok(lines) => {
                self.headers = Some(Headers::parse(&httpmsg::latin1(&lines.concat())));
                Ok(true)
            }
            Err(HeaderLimit::LineTooLong(explain)) => {
                self.send_error(431, Some("Line too long".to_owned()), Some(explain))?;
                Ok(false)
            }
            Err(HeaderLimit::TooMany(explain)) => {
                self.send_error(431, Some("Too many headers".to_owned()), Some(explain))?;
                Ok(false)
            }
        }
    }

    fn header(&self, name: &str) -> Option<String> {
        self.headers.as_ref().and_then(|headers| headers.get(name)).map(str::to_owned)
    }

    // ---- response writing (`BaseHTTPRequestHandler`) ----

    fn write(&self, data: &[u8]) -> PyResult<()> {
        self.connection.sendall(data).map_err(socket_error)
    }

    /// The service's `log_message` override prints a line only when its second argument
    /// starts with "5": the status of a 5xx response, or an error message that happens to.
    fn log_message(&self, second_argument: &str, message: &str) {
        if !second_argument.starts_with('5') {
            return;
        }
        let when = chrono::Local::now().format("%d/%b/%Y %H:%M:%S");
        let _ = writeln!(io::stderr().lock(), "{} - - [{when}] {}", self.peer.ip(), escape_log(message));
    }

    fn send_response(&mut self, code: u16, message: Option<&str>) -> PyResult<()> {
        let status = code.to_string();
        self.log_message(&status, &format!("\"{}\" {status} -", self.requestline));
        if self.request_version != HTTP_0_9 {
            let line = format!("HTTP/1.0 {code} {}\r\n", message.unwrap_or(status_text(code).0));
            self.headers_buffer.extend(latin1_encode(&line)?);
        }
        self.send_header("Server", SERVER_VERSION)?;
        let date = chrono::Utc::now().format("%a, %d %b %Y %H:%M:%S GMT").to_string();
        self.send_header("Date", &date)
    }

    fn send_header(&mut self, keyword: &str, value: &str) -> PyResult<()> {
        if self.request_version != HTTP_0_9 {
            self.headers_buffer.extend(latin1_encode(&format!("{keyword}: {value}\r\n"))?);
        }
        Ok(())
    }

    fn end_headers(&mut self) -> PyResult<()> {
        if self.request_version != HTTP_0_9 {
            self.headers_buffer.extend_from_slice(b"\r\n");
            let block = std::mem::take(&mut self.headers_buffer);
            self.write(&block)?;
        }
        Ok(())
    }

    /// `send_error`: an HTML error page with `Connection: close` (every code sent here is an
    /// error status, so the page is never omitted).
    fn send_error(&mut self, code: u16, message: Option<String>, explain: Option<String>) -> PyResult<()> {
        let (short, long) = status_text(code);
        let message = message.unwrap_or_else(|| short.to_owned());
        let explain = explain.unwrap_or_else(|| long.to_owned());
        self.log_message(&message, &format!("code {code}, message {message}"));
        self.send_response(code, Some(&message))?;
        self.send_header("Connection", "close")?;
        let body = error_page(code, &message, &explain).into_bytes();
        self.send_header("Content-Type", "text/html;charset=utf-8")?;
        self.send_header("Content-Length", &body.len().to_string())?;
        self.end_headers()?;
        if self.command.as_deref() != Some("HEAD") {
            self.write(&body)?;
        }
        Ok(())
    }

    /// `json_response`: the value is encoded before anything is sent, so an encoding error
    /// leaves the connection unanswered for the caller to handle.
    fn json_response(&mut self, status: u16, value: &Value) -> PyResult<()> {
        let encoded = Dump::new().ensure_ascii(false).dumps_strict(value)?;
        self.send_json(status, encoded.as_bytes())
    }

    fn send_json(&mut self, status: u16, encoded: &[u8]) -> PyResult<()> {
        self.send_response(status, None)?;
        self.send_header("Content-Type", "application/json; charset=utf-8")?;
        self.send_header("Content-Length", &encoded.len().to_string())?;
        self.send_header("Cache-Control", "no-store")?;
        self.send_header("X-Content-Type-Options", "nosniff")?;
        self.end_headers()?;
        self.write(encoded)
    }

    // ---- the service's handler ----

    /// Loopback `Host`, same-origin `Origin` and, for a mutation, no cross-site fetch.
    fn boundary(&mut self, mutation: bool) -> PyResult<bool> {
        let port = self.shared.port;
        let allowed = [
            format!("127.0.0.1:{port}"),
            format!("localhost:{port}"),
            format!("127.0.0.1:{DEFAULT_PORT}"),
            format!("localhost:{DEFAULT_PORT}"),
        ];
        let host = self.header("Host").unwrap_or_default();
        if !allowed.contains(&host) {
            self.json_response(403, &error_body("Loopback Host header required"))?;
            return Ok(false);
        }
        if let Some(origin) = self.header("Origin")
            && !origin.is_empty()
            && !allowed.iter().any(|item| origin == format!("http://{item}"))
        {
            self.json_response(403, &error_body("Cross-origin requests are not allowed"))?;
            return Ok(false);
        }
        if mutation && self.header("Sec-Fetch-Site").as_deref() == Some("cross-site") {
            self.json_response(403, &error_body("Cross-site mutation is not allowed"))?;
            return Ok(false);
        }
        Ok(true)
    }

    fn do_get(&mut self) -> PyResult<()> {
        if !self.boundary(false)? {
            return Ok(());
        }
        let shared = self.shared;
        let parsed = urlsplit(&self.path)?;
        let params = parse_qs(&parsed.query);
        match parsed.path.as_str() {
            "/api/status" => self.json_response(200, &shared.service.status()),
            "/api/sources" => self.sources(&params),
            "/api/coverage" => self.send_json(200, shared.service.coverage_body()?),
            "/api/prices" => self.prices(),
            "/api/advisory/contracts" => self.json_response(200, &advisory::advisory_contract()),
            "/api/events" => self.events(&params),
            path if path.starts_with("/api/") => self.json_response(404, &error_body("Unknown API endpoint")),
            path => self.serve_static(path),
        }
    }

    fn sources(&mut self, params: &IndexMap<String, Vec<String>>) -> PyResult<()> {
        let shared = self.shared;
        let outcome = (|| {
            let limit = clamp_to(&parse_int(first(params, "limit").unwrap_or("100"))?, 1, 5000);
            let offset = parse_int(first(params, "offset").unwrap_or("0"))?;
            let offset = if is_negative(&offset) { Value::Int(0) } else { offset };
            let query = prefix_chars(first(params, "query").unwrap_or(""), 300);
            let listing = shared.service.listing(first(params, "kind").unwrap_or(""), query, limit, &offset);
            self.json_response(200, &listing)
        })();
        match outcome {
            Err(error) if error.is_value_error() => self.json_response(400, &error_body("Invalid pagination")),
            other => other,
        }
    }

    fn prices(&mut self) -> PyResult<()> {
        let shared = self.shared;
        let outcome = (|| {
            let prices = shared.service.prices()?;
            self.json_response(200, &prices)
        })();
        match outcome {
            Err(error) if error.exc.is_a(Exc::OSError) || error.is_value_error() => {
                self.json_response(503, &pydict! { "error" => "Pricing ledger unavailable", "models" => pylist![] })
            }
            other => other,
        }
    }

    /// Server-sent events after the `after` parameter or `Last-Event-ID`, with a heartbeat
    /// at least every five seconds, for 25 seconds; the browser then reconnects.
    fn events(&mut self, params: &IndexMap<String, Vec<String>>) -> PyResult<()> {
        let cursor = match first(params, "after") {
            Some(after) => after.to_owned(),
            None => self.header("Last-Event-ID").unwrap_or_else(|| "0".to_owned()),
        };
        let mut after = match parse_int(&cursor) {
            Ok(after) => after,
            Err(error) if error.is_value_error() => {
                return self.json_response(400, &error_body("Invalid event cursor"));
            }
            Err(error) => return Err(error),
        };
        self.send_response(200, None)?;
        self.send_header("Content-Type", "text/event-stream")?;
        self.send_header("Cache-Control", "no-store")?;
        self.send_header("Connection", "close")?;
        self.end_headers()?;
        let shared = self.shared;
        let service = &shared.service;
        let deadline = Instant::now() + EVENT_STREAM_SECONDS;
        let outcome = (|| {
            while Instant::now() < deadline && !service.is_stopped() {
                for event in service.events_after(&after, EVENT_WAIT) {
                    let id = event.get("id").cloned().unwrap_or(Value::Null);
                    let frame = format!("id: {}\nevent: source\ndata: {}\n\n", py_str(&id), Dump::new().dumps(&event));
                    self.write(frame.as_bytes())?;
                    after = id;
                }
                self.write(b": heartbeat\n\n")?;
            }
            Ok(())
        })();
        match outcome {
            Err(error) if matches!(exception_name(&error), "BrokenPipeError" | "ConnectionResetError") => Ok(()),
            other => other,
        }
    }

    /// A file from the production build, or `index.html` for an extensionless route.
    fn serve_static(&mut self, path: &str) -> PyResult<()> {
        let root = fsio::realpath(&fsio::join(&self.shared.service.root(), OsStr::new("dist")))?;
        let decoded = unquote(path);
        let parts: Vec<&str> = decoded.split('/').filter(|part| !part.is_empty() && *part != ".").collect();
        if parts.iter().any(|part| part.starts_with('.')) {
            return self.json_response(404, &error_body("File not found"));
        }
        let mut target = fsio::realpath(&fsio::join(&root, OsStr::new(decoded.trim_start_matches('/'))))?;
        if !target.starts_with(&root) {
            return self.json_response(404, &error_body("File not found"));
        }
        if !fsio::path_is_file(&target)? {
            if parts.last().is_some_and(|name| has_suffix(name)) {
                return self.json_response(404, &error_body("File not found"));
            }
            target = fsio::join(&root, OsStr::new("index.html"));
        }
        if !fsio::path_is_file(&target)? {
            return self.json_response(503, &error_body(MISSING_BUILD));
        }
        let name = target.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        self.send_response(200, None)?;
        let content_type = mimetypes::guess_type(&name)?.unwrap_or_else(|| "application/octet-stream".to_owned());
        self.send_header("Content-Type", &content_type)?;
        self.send_header("Content-Length", &fsio::file_size(&target)?.to_string())?;
        self.send_header("X-Content-Type-Options", "nosniff")?;
        self.send_header("Cache-Control", if name == "index.html" { "no-cache" } else { "public, max-age=3600" })?;
        self.end_headers()?;
        let mut file = File::open(&target).map_err(|error| fsio::os_error(&error, &target))?;
        let mut chunk = vec![0; STATIC_CHUNK];
        loop {
            let mut filled = 0;
            while filled < chunk.len() {
                match file.read(&mut chunk[filled..]) {
                    Ok(0) => break,
                    Ok(n) => filled += n,
                    Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                    Err(error) => return Err(PyErr::os(fsio::os_error_message(&error, None))),
                }
            }
            if filled == 0 {
                return Ok(());
            }
            self.write(&chunk[..filled])?;
        }
    }

    fn do_post(&mut self) -> PyResult<()> {
        if !self.boundary(true)? {
            return Ok(());
        }
        // A POST is never HTTP/0.9, so its headers were parsed.
        let content_type = self.headers.as_ref().map_or_else(|| "text/plain".to_owned(), Headers::content_type);
        if content_type != "application/json" {
            return self.json_response(415, &error_body("Use application/json"));
        }
        match self.post_json() {
            Err(error) if error.exc.is_a(Exc::AdvisoryEvidenceUnavailable) => {
                self.json_response(503, &error_body("Advisory evidence catalog unavailable"))
            }
            Err(error)
                if error.is_value_error() || error.exc.is_a(Exc::TypeError) || error.exc.is_a(Exc::TimeoutError) =>
            {
                self.json_response(400, &pydict! { "error" => prefix_chars(&error.msg, 300) })
            }
            other => other,
        }
    }

    /// The body of `do_POST`'s `try` block.
    fn post_json(&mut self) -> PyResult<()> {
        let shared = self.shared;
        let declared = self.header("Content-Length").unwrap_or_else(|| "0".to_owned());
        let length = match parse_int(&declared)? {
            Value::Int(length) if 0 < length && length <= MAX_BODY_BYTES => length as usize,
            _ => return self.json_response(413, &error_body("Request body size is invalid")),
        };
        self.connection.set_timeout(POST_TIMEOUT);
        let raw = self.rfile.read(length).map_err(socket_error)?;
        let data = json::loads_bytes_within(&raw, SERVICE_JSON_DEPTH)?;
        let Some(fields) = data.as_dict() else {
            return Err(PyErr::value("JSON object required"));
        };
        let path = urlsplit(&self.path)?.path;
        match path.as_str() {
            "/api/advisory/review" => {
                let catalog = shared.evidence_catalog()?;
                return self.json_response(200, &advisory::semantic_review(&data, Some(&catalog))?);
            }
            "/api/advisory/propose" => {
                let catalog = shared.evidence_catalog()?;
                return self.json_response(200, &advisory::propose(&data, Some(&catalog), None)?);
            }
            _ => {}
        }
        if fields.keys().any(|key| !SETTINGS_KEYS.contains(&key.as_str())) {
            return Err(PyErr::value("Only fixed source IDs and monitor settings are accepted"));
        }
        match path.as_str() {
            "/api/refresh" => {
                let result = shared.service.start_refresh(shared.service.select(fields)?)?;
                let accepted = result.get("accepted").is_some_and(Value::truthy);
                self.json_response(if accepted { 202 } else { 409 }, &result)
            }
            "/api/monitor" => self.json_response(200, &shared.service.set_monitor(fields)?),
            _ => self.json_response(404, &error_body("Unknown API endpoint")),
        }
    }
}

// ---- `unibench serve` ----

const SPEC: Spec = Spec {
    prog: "unibench serve",
    description: "Loopback HTTP service, fixed-source refresh jobs and opt-in monitoring.",
    abbrev: true,
    options: &[
        Opt { flag: "--port", kind: Kind::Int, help: None },
        Opt { flag: "--workers", kind: Kind::Int, help: None },
        Opt { flag: "--write-registry", kind: Kind::Switch, help: None },
    ],
};

extern "C" fn interrupted(_signal: libc::c_int) {
    INTERRUPTED.store(true, Ordering::SeqCst);
}

/// An `int()` option value as an `i64`, saturating beyond its range.
fn saturating_i64(decimal: &str) -> i64 {
    decimal.parse().unwrap_or(if decimal.starts_with('-') { i64::MIN } else { i64::MAX })
}

pub fn main(argv: &[String]) -> ExitCode {
    let parsed = match SPEC.parse(argv) {
        Ok(parsed) => parsed,
        Err(code) => return code,
    };
    let port = parsed.value("--port").unwrap_or("4317").to_owned();
    let workers = saturating_i64(parsed.value("--workers").unwrap_or("6"));
    let write_registry = parsed.flag("--write-registry");
    // Startup decodes the state cache, and requests decode bodies, recursively.
    let worker = thread::Builder::new()
        .name("unibench-serve".to_owned())
        .stack_size(THREAD_STACK)
        .spawn(move || pipeline::finish(run(&port, workers, write_registry), "", &[]));
    match worker {
        Ok(handle) => handle.join().unwrap_or(ExitCode::from(1)),
        Err(_) => {
            eprintln!("RuntimeError: can't start new thread");
            ExitCode::from(1)
        }
    }
}

fn run(port: &str, workers: i64, write_registry: bool) -> PyResult<()> {
    let root = fsio::project_root();
    let mut options = Options::new(root);
    options.workers = workers;
    let service = SourceService::open(options)?;
    let mut stdout = io::stdout();
    let stdout_error = |error: io::Error| PyErr::os(fsio::os_error_message(&error, None));
    if write_registry {
        let target = root.join("data/live/source-registry.json");
        let document = Dump::new().ensure_ascii(false).indent(2).dumps(&service.registry_document()) + "\n";
        fsio::write_atomic(&target, document.as_bytes())?;
        service.close();
        let report = pydict! {
            "output" => target.to_string_lossy().into_owned(),
            "sources" => service.sources().len(),
            "benchmarks" => service.coverage().len(),
        };
        return writeln!(stdout, "{}", Dump::new().dumps(&report)).map_err(stdout_error);
    }
    let port = port.parse::<u16>().map_err(|_| PyErr::new(Exc::OverflowError, "bind(): port must be 0-65535."))?;
    let server = Server::bind(port, Arc::clone(&service))?;
    let started = pydict! {
        "service" => SERVICE_NAME,
        "url" => format!("http://127.0.0.1:{port}"),
        "sources" => service.sources().len(),
        "monitorEnabled" => false,
    };
    writeln!(stdout, "{}", Dump::new().dumps(&started)).and_then(|()| stdout.flush()).map_err(stdout_error)?;
    // Ctrl-C ends the accept loop; Python caught KeyboardInterrupt there and exited 0.
    // SAFETY: the handler only stores to an atomic, which is async-signal-safe.
    unsafe { libc::signal(libc::SIGINT, interrupted as *const () as libc::sighandler_t) };
    server.serve_forever(POLL_INTERVAL);
    service.close();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_follow_parse_request() {
        assert_eq!(http_version("HTTP/1.1"), Some((1, "1.1")));
        assert_eq!(http_version("HTTP/2.0"), Some((2, "2.0")));
        assert_eq!(http_version("HTTP/0012.03"), Some((12, "0012.03")));
        for bad in
            ["HTTP/1", "HTTP/1.1.1", "HTTP/1.", "HTTP/.1", "HTTP/1.x", "http/1.1", "HTTP/².1", "HTTP/12345678901.0"]
        {
            assert_eq!(http_version(bad), None, "{bad}");
        }
    }

    #[test]
    fn error_page_matches_cpython() {
        let page = error_page(400, "Bad request syntax ('<x> & y')", "Bad request syntax or unsupported method");
        assert_eq!(
            page,
            "<!DOCTYPE HTML>\n<html lang=\"en\">\n    <head>\n        <meta charset=\"utf-8\">\n        <title>Error response</title>\n    </head>\n    <body>\n        <h1>Error response</h1>\n        <p>Error code: 400</p>\n        <p>Message: Bad request syntax ('&lt;x&gt; &amp; y').</p>\n        <p>Error code explanation: 400 - Bad request syntax or unsupported method.</p>\n    </body>\n</html>\n"
        );
    }

    #[test]
    fn log_lines_escape_controls_and_backslashes() {
        assert_eq!(
            escape_log("\"GET /\u{1b}[31m\\ HTTP/1.0\" 501 -\u{85}é"),
            "\"GET /\\x1b[31m\\\\ HTTP/1.0\" 501 -\\x85é"
        );
    }

    #[test]
    fn suffixes_follow_pathlib() {
        assert!(has_suffix("app.js"));
        assert!(has_suffix("a.b.c"));
        assert!(!has_suffix("route"));
        assert!(!has_suffix("trailing."));
        assert!(!has_suffix(""));
    }

    #[test]
    fn socket_timeouts_are_timeout_errors() {
        let timeout = socket_error(timed_out());
        assert_eq!((timeout.exc, timeout.msg.as_str()), (Exc::TimeoutError, "timed out"));
        let broken = socket_error(io::Error::from_raw_os_error(libc::EPIPE));
        assert_eq!(exception_name(&broken), "BrokenPipeError");
        assert_eq!(broken.msg, "[Errno 32] Broken pipe");
    }
}
