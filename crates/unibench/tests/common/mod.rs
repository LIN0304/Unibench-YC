//! Helpers shared by the HTTP integration tests: a scratch directory, a running loopback
//! server and a minimal HTTP/1.1 client that sends what `http.client` sent in the Python
//! tests.

#![allow(dead_code)]

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use unibench::backend::server::Server;
use unibench::backend::service::SourceService;
use unibench::py::json::{self, Dump, Value};

/// The repository checkout.
pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap()
}

/// A directory removed when dropped, unique per test.
pub struct Scratch(pub PathBuf);

impl Scratch {
    pub fn new(name: &str) -> Self {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let unique = COUNTER.fetch_add(1, Ordering::SeqCst);
        let path = std::env::temp_dir().join(format!("unibench-{name}-{}-{unique}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Scratch(path)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A server accepting connections on its own thread until dropped (`server.shutdown()`,
/// `server_close()` and `service.close()` in the Python tests' cleanup).
pub struct Running {
    pub server: Arc<Server>,
    thread: Option<JoinHandle<()>>,
}

impl Running {
    pub fn start(service: Arc<SourceService>) -> Running {
        let server = Arc::new(Server::bind(0, service).unwrap());
        let serving = Arc::clone(&server);
        let thread = thread::spawn(move || serving.serve_forever(Duration::from_millis(10)));
        Running { server, thread: Some(thread) }
    }

    pub fn port(&self) -> u16 {
        self.server.port()
    }

    pub fn service(&self) -> &Arc<SourceService> {
        self.server.service()
    }

    pub fn request(&self, method: &str, path: &str, body: Option<&Value>, headers: &[(&str, &str)]) -> Response {
        request(self.port(), method, path, body, headers)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.server.shutdown();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        self.server.service().close();
    }
}

pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Response {
    pub fn json(&self) -> Value {
        json::loads_bytes(&self.body).unwrap_or_else(|error| {
            panic!("{}: {}", error.message, String::from_utf8_lossy(&self.body));
        })
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str())
    }
}

/// One request as the Python tests sent it: JSON content type by default, `Host` naming
/// the server unless a header overrides it, the body encoded by `json.dumps`, and
/// `Content-Length: 0` for a POST without one.
pub fn request(port: u16, method: &str, path: &str, body: Option<&Value>, headers: &[(&str, &str)]) -> Response {
    let encoded = body.map(|value| Dump::new().dumps(value).into_bytes());
    send(port, method, path, encoded.as_deref(), headers)
}

/// [`request`] with a raw body, each read allowed [`READ_TIMEOUT`].
pub fn send(port: u16, method: &str, path: &str, body: Option<&[u8]>, headers: &[(&str, &str)]) -> Response {
    send_within(port, method, path, body, headers, READ_TIMEOUT)
}

/// How long one read of a response may wait (`http.client.HTTPConnection(timeout=5)`).
pub const READ_TIMEOUT: Duration = Duration::from_secs(5);

/// [`send`] with a per-read timeout of the caller's choosing.
pub fn send_within(
    port: u16,
    method: &str,
    path: &str,
    body: Option<&[u8]>,
    headers: &[(&str, &str)],
    timeout: Duration,
) -> Response {
    let mut merged: Vec<(String, String)> = vec![("Content-Type".to_owned(), "application/json".to_owned())];
    for (name, value) in headers {
        match merged.iter_mut().find(|(key, _)| key.eq_ignore_ascii_case(name)) {
            Some(entry) => entry.1 = (*value).to_owned(),
            None => merged.push(((*name).to_owned(), (*value).to_owned())),
        }
    }
    let mut head = format!("{method} {path} HTTP/1.1\r\n");
    if !merged.iter().any(|(key, _)| key.eq_ignore_ascii_case("host")) {
        head.push_str(&format!("Host: 127.0.0.1:{port}\r\n"));
    }
    head.push_str("Accept-Encoding: identity\r\n");
    match body {
        Some(body) => head.push_str(&format!("Content-Length: {}\r\n", body.len())),
        None if method == "POST" => head.push_str("Content-Length: 0\r\n"),
        None => {}
    }
    for (name, value) in &merged {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream.set_read_timeout(Some(timeout)).unwrap();
    let mut payload = head.into_bytes();
    payload.extend_from_slice(body.unwrap_or_default());
    // The server may answer (and close) before reading an oversized body, so the body is
    // written while the response is read.
    let mut writer = stream.try_clone().unwrap();
    let sender = thread::spawn(move || {
        let _ = writer.write_all(&payload);
    });
    let mut raw = Vec::new();
    let mut chunk = [0; 65536];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&chunk[..n]),
            // A reset after the response arrived (unread request bytes) ends the exchange.
            Err(error) if error.kind() == std::io::ErrorKind::ConnectionReset && !raw.is_empty() => break,
            Err(error) => panic!("reading the response to {method} {path}: {error}"),
        }
    }
    let _ = sender.join();
    parse_response(&raw)
}

fn parse_response(raw: &[u8]) -> Response {
    let split = raw.windows(4).position(|window| window == b"\r\n\r\n").expect("a complete response head");
    let head = String::from_utf8_lossy(&raw[..split]).into_owned();
    let mut lines = head.split("\r\n");
    let status_line = lines.next().unwrap();
    let status = status_line.split(' ').nth(1).and_then(|code| code.parse().ok()).expect("a status code");
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.to_owned(), value.trim().to_owned()))
        .collect();
    Response { status, headers, body: raw[split + 4..].to_vec() }
}

/// `value[key]` for a JSON object, panicking when absent.
pub fn at<'a>(value: &'a Value, key: &str) -> &'a Value {
    value.get(key).unwrap_or_else(|| panic!("missing key {key:?}"))
}

/// `os.utime(path, ns=(ns, ns))`.
pub fn set_mtime(path: &Path, ns: u64) {
    let time = std::time::UNIX_EPOCH + Duration::from_nanos(ns);
    let times = std::fs::FileTimes::new().set_accessed(time).set_modified(time);
    std::fs::File::options().write(true).open(path).unwrap().set_times(times).unwrap();
}

/// `path.stat().st_mtime_ns`.
pub fn mtime_ns(path: &Path) -> i128 {
    use std::os::unix::fs::MetadataExt;
    let metadata = std::fs::metadata(path).unwrap();
    i128::from(metadata.mtime()) * 1_000_000_000 + i128::from(metadata.mtime_nsec())
}

/// `sorted(directory.iterdir())`.
pub fn entries(directory: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(directory).unwrap().map(|entry| entry.unwrap().path()).collect();
    paths.sort();
    paths
}

/// The `unibench` command-line binary built with these tests.
pub fn unibench() -> std::process::Command {
    std::process::Command::new(env!("CARGO_BIN_EXE_unibench"))
}

/// An argument vector as `main` receives it.
pub fn args(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_owned()).collect()
}

/// Read and parse a JSON file.
pub fn read_json(path: &Path) -> Value {
    json::loads(&std::fs::read_to_string(path).unwrap()).unwrap()
}
