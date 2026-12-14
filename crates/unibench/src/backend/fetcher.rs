//! Bounded public source retrieval with validated and pinned network addresses.
//!
//! The request, the response framing and every refusal follow the Python
//! `backend/fetcher.py` this module replaced, whose HTTP layer was CPython's `http.client`:
//! the same headers in the same order, the same status-line, header-block and chunk rules,
//! the same byte, time and redirect limits and the same messages. TLS is rustls with the
//! platform trust store in place of OpenSSL.

use crate::backend::sources::normalized_url;
use crate::fsio;
use crate::py::httpmsg::{self, BufferedReader, HeaderLimit, Headers, latin1};
use crate::py::ip::ip_address;
use crate::py::json::Value;
use crate::py::url::{urljoin, urlsplit};
use crate::py::{Exc, PyErr, PyResult, int, text};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::collections::HashSet;
use std::io::{self, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

pub const MAX_BYTES: i64 = 4 * 1024 * 1024;
pub const TIMEOUT: Duration = Duration::from_secs(8);
pub const MAX_REDIRECTS: usize = 4;
/// `http.client._MAXINTERIMRESPONSES`: `100 Continue` responses tolerated before the final one.
const MAX_INTERIM_RESPONSES: usize = 100;
const USER_AGENT: &str = "UniBench-Local-Source-Monitor/1.0 (+source-verification)";
const ACCEPT: &str = "text/html,application/json,text/plain,application/pdf;q=0.9,*/*;q=0.5";

/// A successful retrieval: the body and what the service records about it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Fetched {
    pub body: Vec<u8>,
    pub final_url: String,
    pub http_status: i64,
    pub content_type: String,
    pub etag: String,
    pub last_modified: String,
}

/// A connected byte stream to one pinned address.
pub trait Connection: Read + Write + Send {
    /// `sock.settimeout(timeout)` for the reads that follow.
    fn set_read_timeout(&mut self, timeout: Duration) -> io::Result<()>;
}

/// The network operations `retrieve` performs. Tests substitute scripted ones; the
/// default resolution enforces the public-address rule.
pub trait Network: Send + Sync {
    /// `socket.getaddrinfo(host, port, type=SOCK_STREAM)` as numeric address strings.
    fn resolve(&self, host: &str, port: u16) -> io::Result<Vec<String>>;

    /// Connect to `address:port`; over HTTPS, `host` is the SNI name and the certificate
    /// must be valid for it.
    fn connect(
        &self,
        https: bool,
        host: &str,
        address: &str,
        port: u16,
        timeout: Duration,
    ) -> PyResult<Box<dyn Connection>>;

    /// `public_addresses(host, port)`.
    fn public_addresses(&self, host: &str, port: u16) -> PyResult<Vec<String>> {
        check_public_addresses(host, self.resolve(host, port))
    }
}

/// The addresses of a lookup, deduplicated in order; refused unless every one is public.
pub fn check_public_addresses(host: &str, results: io::Result<Vec<String>>) -> PyResult<Vec<String>> {
    let results = results.map_err(|_| PyErr::value(format!("DNS lookup failed for {host}")))?;
    let mut addresses: Vec<String> = Vec::new();
    for address in results {
        if !addresses.contains(&address) {
            addresses.push(address);
        }
    }
    let not_public = || PyErr::value("Source address is not a public network destination");
    if addresses.is_empty() {
        return Err(not_public());
    }
    for address in &addresses {
        if !ip_address(address)?.is_global() {
            return Err(not_public());
        }
    }
    Ok(addresses)
}

/// The operating system's resolver, TCP and rustls with the platform's trusted roots.
pub struct SystemNetwork;

impl Network for SystemNetwork {
    fn resolve(&self, host: &str, port: u16) -> io::Result<Vec<String>> {
        Ok((host, port).to_socket_addrs()?.map(|address| address.ip().to_string()).collect())
    }

    fn connect(
        &self,
        https: bool,
        host: &str,
        address: &str,
        port: u16,
        timeout: Duration,
    ) -> PyResult<Box<dyn Connection>> {
        connect_pinned(https, host, address, port, timeout)
    }
}

/// `socket.create_connection((address, port), timeout)`, then for HTTPS the handshake that
/// `SSLContext.wrap_socket(sock, server_hostname=host)` performs.
pub fn connect_pinned(
    https: bool,
    host: &str,
    address: &str,
    port: u16,
    timeout: Duration,
) -> PyResult<Box<dyn Connection>> {
    let ip: IpAddr =
        address.parse().map_err(|_| PyErr::os(format!("[Errno -2] Name or service not known: {address}")))?;
    let mut stream =
        TcpStream::connect_timeout(&SocketAddr::new(ip, port), timeout).map_err(|e| socket_error(&e, None))?;
    stream.set_read_timeout(Some(timeout)).map_err(|e| socket_error(&e, None))?;
    stream.set_write_timeout(Some(timeout)).map_err(|e| socket_error(&e, None))?;
    if !https {
        // `HTTPConnection.connect` disables Nagle's algorithm; the pinned TLS one does not.
        let _ = stream.set_nodelay(true);
        return Ok(Box::new(Plain(stream)));
    }
    let name = ServerName::try_from(host.to_owned()).map_err(|_| {
        PyErr::value(format!("server_hostname cannot be an empty string or start with a leading dot.: {host}"))
    })?;
    let mut session = ClientConnection::new(tls_config()?, name).map_err(|e| ssl_error(&e, host))?;
    while session.is_handshaking() {
        session.complete_io(&mut stream).map_err(|e| socket_error(&e, Some((Operation::Handshake, host))))?;
    }
    Ok(Box::new(Tls { stream: StreamOwned::new(session, stream) }))
}

/// `ssl.create_default_context()`: certificate and host-name verification against the
/// platform trust store (which honours `SSL_CERT_FILE` and `SSL_CERT_DIR`).
fn tls_config() -> PyResult<Arc<ClientConfig>> {
    static CONFIG: OnceLock<Result<Arc<ClientConfig>, String>> = OnceLock::new();
    CONFIG
        .get_or_init(|| {
            let mut roots = RootCertStore::empty();
            let loaded = rustls_native_certs::load_native_certs();
            for certificate in loaded.certs {
                let _ = roots.add(certificate);
            }
            // ring has no hybrid post-quantum key exchange, which OpenSSL 3.5 offers. The
            // sources are public pages: what TLS must guarantee here is the server's
            // identity and the integrity of the response, and ring verifies both.
            #[allow(deprecated)]
            let provider = Arc::new(rustls::crypto::ring::default_provider());
            let config = ClientConfig::builder_with_provider(provider)
                .with_protocol_versions(&[&rustls::version::TLS13, &rustls::version::TLS12])
                .map_err(|e| e.to_string())?
                .with_root_certificates(roots)
                .with_no_client_auth();
            Ok(Arc::new(config))
        })
        .clone()
        .map_err(|message| PyErr::new(Exc::SSLError, message))
}

/// The step of the exchange an I/O failure happened in; TLS names its timeouts by it.
#[derive(Clone, Copy)]
enum Operation {
    Handshake,
    Read,
    Write,
}

/// The `ssl` module's text for a failure rustls reports: OpenSSL's reason string, with
/// the source line CPython 3.13's `_ssl.c` raises it from.
fn ssl_error(error: &rustls::Error, host: &str) -> PyErr {
    use rustls::{CertificateError as C, Error as E, InvalidMessage as M};
    // The reason's code is its upper-case form; the "ssl/tls alert" family kept SSLV3 codes.
    let ssl = |reason: &str| {
        let code = reason.replacen("ssl/tls", "sslv3", 1).to_ascii_uppercase().replace(' ', "_");
        PyErr::new(Exc::SSLError, format!("[SSL: {code}] {reason} (_ssl.c:1035)"))
    };
    let verify = |reason: &str| {
        PyErr::new(
            Exc::SSLError,
            format!("[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: {reason} (_ssl.c:1035)"),
        )
    };
    match error {
        E::InvalidCertificate(certificate) => match certificate {
            C::UnknownIssuer => verify("unable to get local issuer certificate"),
            C::NotValidForName | C::NotValidForNameContext { .. } => {
                verify(&format!("Hostname mismatch, certificate is not valid for '{host}'."))
            }
            C::Expired | C::ExpiredContext { .. } => verify("certificate has expired"),
            C::NotValidYet | C::NotValidYetContext { .. } => verify("certificate is not yet valid"),
            C::Revoked => verify("certificate revoked"),
            C::BadSignature => verify("certificate signature failure"),
            C::InvalidPurpose | C::InvalidPurposeContext { .. } => verify("unsupported certificate purpose"),
            C::UnhandledCriticalExtension => verify("unhandled critical extension"),
            // A certificate that is its own authority and is not trusted: what `openssl req
            // -x509` makes, and what OpenSSL reports as self-signed.
            C::Other(other) if matches!(other.0.downcast_ref(), Some(webpki::Error::CaUsedAsEndEntity)) => {
                verify("self-signed certificate")
            }
            other => verify(&format!("{other:?}")),
        },
        E::InvalidMessage(M::InvalidContentType | M::UnknownProtocolVersion) => ssl("wrong version number"),
        E::AlertReceived(alert) => match alert_reason(u8::from(*alert)) {
            Some(reason) => ssl(reason),
            None => PyErr::new(Exc::SSLError, format!("[SSL] {error} (_ssl.c:1035)")),
        },
        other => PyErr::new(Exc::SSLError, format!("[SSL] {other} (_ssl.c:1035)")),
    }
}

/// OpenSSL 3.5's reason for a fatal alert from the server, by alert number.
fn alert_reason(alert: u8) -> Option<&'static str> {
    Some(match alert {
        0x0a => "ssl/tls alert unexpected message",
        0x14 => "ssl/tls alert bad record mac",
        0x15 => "tlsv1 alert decryption failed",
        0x16 => "tlsv1 alert record overflow",
        0x1e => "ssl/tls alert decompression failure",
        0x28 => "ssl/tls alert handshake failure",
        0x29 => "ssl/tls alert no certificate",
        0x2a => "ssl/tls alert bad certificate",
        0x2b => "ssl/tls alert unsupported certificate",
        0x2c => "ssl/tls alert certificate revoked",
        0x2d => "ssl/tls alert certificate expired",
        0x2e => "ssl/tls alert certificate unknown",
        0x2f => "ssl/tls alert illegal parameter",
        0x30 => "tlsv1 alert unknown ca",
        0x31 => "tlsv1 alert access denied",
        0x32 => "tlsv1 alert decode error",
        0x33 => "tlsv1 alert decrypt error",
        0x3c => "tlsv1 alert export restriction",
        0x46 => "tlsv1 alert protocol version",
        0x47 => "tlsv1 alert insufficient security",
        0x50 => "tlsv1 alert internal error",
        0x56 => "tlsv1 alert inappropriate fallback",
        0x5a => "tlsv1 alert user cancelled",
        0x64 => "tlsv1 alert no renegotiation",
        0x6d => "tlsv13 alert missing extension",
        0x6e => "tlsv1 unsupported extension",
        0x6f => "tlsv1 certificate unobtainable",
        0x70 => "tlsv1 unrecognized name",
        0x71 => "tlsv1 bad certificate status response",
        0x72 => "tlsv1 bad certificate hash value",
        0x73 => "tlsv1 alert unknown psk identity",
        0x74 => "tlsv13 alert certificate required",
        0x78 => "tlsv1 alert no application protocol",
        _ => return None,
    })
}

/// `str(error)` for a socket failure: CPython's timeout wording (which the `ssl` module
/// varies by operation), the TLS layer's own errors, or `[Errno N] message`.
fn socket_error(error: &io::Error, tls: Option<(Operation, &str)>) -> PyErr {
    if matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) {
        let message = match tls {
            None => "timed out",
            Some((Operation::Read, _)) => "The read operation timed out",
            Some((Operation::Write, _)) => "The write operation timed out",
            Some((Operation::Handshake, _)) => "_ssl.c:1018: The handshake operation timed out",
        };
        return PyErr::new(Exc::TimeoutError, message);
    }
    if let Some((_, host)) = tls {
        if let Some(inner) = error.get_ref().and_then(|e| e.downcast_ref::<rustls::Error>()) {
            return ssl_error(inner, host);
        }
        if error.kind() == io::ErrorKind::UnexpectedEof {
            return PyErr::new(
                Exc::SSLError,
                "[SSL: UNEXPECTED_EOF_WHILE_READING] EOF occurred in violation of protocol (_ssl.c:1035)",
            );
        }
    }
    PyErr::new(Exc::OSError, fsio::os_error_message(error, None))
}

struct Plain(TcpStream);

impl Read for Plain {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.0.read(buf)
    }
}

impl Write for Plain {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0.write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}

impl Connection for Plain {
    fn set_read_timeout(&mut self, timeout: Duration) -> io::Result<()> {
        self.0.set_read_timeout(Some(timeout))
    }
}

struct Tls {
    stream: StreamOwned<ClientConnection, TcpStream>,
}

impl Read for Tls {
    /// A peer that closes without `close_notify` ends the stream, as `SSLSocket` reads do
    /// with `suppress_ragged_eofs`.
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self.stream.read(buf) {
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => Ok(0),
            other => other,
        }
    }
}

impl Write for Tls {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.stream.write(buf)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.stream.flush()
    }
}

impl Connection for Tls {
    fn set_read_timeout(&mut self, timeout: Duration) -> io::Result<()> {
        self.stream.sock.set_read_timeout(Some(timeout))
    }
}

/// How a failure inside the exchange is reported: an exception, or an I/O error that is
/// turned into one with the transport's wording.
enum Failure {
    Py(PyErr),
    Io(io::Error, Operation),
}

impl From<PyErr> for Failure {
    fn from(e: PyErr) -> Self {
        Failure::Py(e)
    }
}

fn http_exception(message: impl Into<String>) -> Failure {
    Failure::Py(PyErr::new(Exc::HTTPException, message))
}

/// `str(IncompleteRead(partial, expected))`.
fn incomplete_read(read: usize, expected: Option<usize>) -> Failure {
    let more = expected.map(|n| format!(", {n} more expected")).unwrap_or_default();
    http_exception(format!("IncompleteRead({read} bytes read{more})"))
}

fn header_limit(limit: HeaderLimit) -> Failure {
    match limit {
        HeaderLimit::LineTooLong(message) | HeaderLimit::TooMany(message) => http_exception(message),
    }
}

/// `http.client.HTTPResponse` after `begin()`, reading through `read1`.
struct Response<'a> {
    /// `None` once `_close_conn()` has run.
    fp: Option<BufferedReader<&'a mut dyn Connection>>,
    status: i64,
    headers: Headers,
    chunked: bool,
    chunk_left: Option<i128>,
    length: Option<i128>,
    will_close: bool,
}

impl<'a> Response<'a> {
    fn begin(connection: &'a mut dyn Connection) -> Result<Self, Failure> {
        let mut fp = BufferedReader::new(connection);
        let mut interim = 0;
        let (version, status) = loop {
            let (version, status) = read_status(&mut fp)?;
            if status != 100 {
                break (version, status);
            }
            if let Err(limit) = httpmsg::read_header_lines(&mut fp).map_err(|e| Failure::Io(e, Operation::Read))? {
                return Err(header_limit(limit));
            }
            interim += 1;
            if interim >= MAX_INTERIM_RESPONSES {
                return Err(http_exception(format!("got more than {MAX_INTERIM_RESPONSES} interim responses")));
            }
        };
        let http11 = if version == "HTTP/1.0" || version == "HTTP/0.9" {
            false
        } else if version.starts_with("HTTP/1.") {
            true
        } else {
            return Err(http_exception(version));
        };
        let lines = match httpmsg::read_header_lines(&mut fp).map_err(|e| Failure::Io(e, Operation::Read))? {
            Ok(lines) => lines,
            Err(limit) => return Err(header_limit(limit)),
        };
        let headers = Headers::parse(&latin1(&lines.concat()));
        let chunked = headers.get("transfer-encoding").is_some_and(|v| !v.is_empty() && text::lower(v) == "chunked");
        let mut length = match headers.get("content-length") {
            Some(declared) if !declared.is_empty() && !chunked => match int::parse_int(declared) {
                Ok(Value::Int(n)) if n >= 0 => Some(i128::from(n)),
                Ok(Value::BigInt(digits)) if !digits.starts_with('-') => Some(i128::MAX),
                _ => None,
            },
            _ => None,
        };
        if status == 204 || status == 304 || (100..200).contains(&status) {
            length = Some(0);
        }
        let mut will_close = check_close(&headers, http11);
        if !will_close && !chunked && length.is_none() {
            will_close = true;
        }
        Ok(Response { fp: Some(fp), status, headers, chunked, chunk_left: None, length, will_close })
    }

    fn close_conn(&mut self) {
        self.fp = None;
    }

    fn fp(&mut self) -> &mut BufferedReader<&'a mut dyn Connection> {
        self.fp.as_mut().expect("the response stream is open")
    }

    fn set_read_timeout(&mut self, timeout: Duration) -> io::Result<()> {
        match self.fp.as_mut() {
            Some(fp) => fp.get_mut().set_read_timeout(timeout),
            None => Ok(()),
        }
    }

    /// `HTTPResponse.read1(n)`.
    fn read1(&mut self, n: i128) -> Result<Vec<u8>, Failure> {
        if self.fp.is_none() {
            return Ok(Vec::new());
        }
        if self.chunked {
            return self.read1_chunked(n);
        }
        let mut n = n;
        if let Some(length) = self.length
            && (n < 0 || n > length)
        {
            n = length;
        }
        let result = self.fp().read1(n).map_err(|e| Failure::Io(e, Operation::Read))?;
        if result.is_empty() && n != 0 {
            self.close_conn();
        } else if let Some(length) = self.length.as_mut() {
            *length -= result.len() as i128;
            if *length == 0 {
                self.close_conn();
            }
        }
        Ok(result)
    }

    fn read1_chunked(&mut self, n: i128) -> Result<Vec<u8>, Failure> {
        let Some(chunk_left) = self.get_chunk_left()? else {
            return Ok(Vec::new());
        };
        if n == 0 {
            return Ok(Vec::new());
        }
        let n = if (0..=chunk_left).contains(&n) { n } else { chunk_left };
        let read = self.fp().read1(n).map_err(|e| Failure::Io(e, Operation::Read))?;
        self.chunk_left = Some(chunk_left - read.len() as i128);
        if read.is_empty() {
            return Err(incomplete_read(0, None));
        }
        Ok(read)
    }

    /// `_get_chunk_left`: the bytes left in the current chunk, reading the next size line
    /// when the chunk is done; `None` after the last chunk.
    fn get_chunk_left(&mut self) -> Result<Option<i128>, Failure> {
        let mut chunk_left = self.chunk_left;
        if chunk_left.is_none_or(|left| left == 0) {
            if chunk_left.is_some() {
                self.safe_read(2)?;
            }
            let line = self.fp().readline(httpmsg::MAX_LINE + 1).map_err(|e| Failure::Io(e, Operation::Read))?;
            if line.len() > httpmsg::MAX_LINE {
                return Err(http_exception(httpmsg::line_too_long("chunk size")));
            }
            let size = match line.iter().position(|&b| b == b';') {
                Some(extension) => &line[..extension],
                None => &line[..],
            };
            let Some(size) = int::parse_hex_bytes(size) else {
                self.close_conn();
                return Err(incomplete_read(0, None));
            };
            chunk_left = Some(size);
            if size == 0 {
                self.discard_trailer()?;
                self.close_conn();
                chunk_left = None;
            }
            self.chunk_left = chunk_left;
        }
        Ok(chunk_left)
    }

    /// `_safe_read(amt)` for the two bytes closing a chunk.
    fn safe_read(&mut self, amount: usize) -> Result<Vec<u8>, Failure> {
        let data = self.fp().read(amount).map_err(|e| Failure::Io(e, Operation::Read))?;
        if data.len() < amount {
            return Err(incomplete_read(data.len(), Some(amount - data.len())));
        }
        Ok(data)
    }

    /// `_read_and_discard_trailer`.
    fn discard_trailer(&mut self) -> Result<(), Failure> {
        let mut trailers = 0;
        loop {
            let line = self.fp().readline(httpmsg::MAX_LINE + 1).map_err(|e| Failure::Io(e, Operation::Read))?;
            if line.len() > httpmsg::MAX_LINE {
                return Err(http_exception(httpmsg::line_too_long("trailer line")));
            }
            if matches!(line.as_slice(), b"" | b"\r\n" | b"\n") {
                return Ok(());
            }
            trailers += 1;
            if trailers > httpmsg::MAX_HEADERS {
                return Err(http_exception(format!("got more than {} trailers", httpmsg::MAX_HEADERS)));
            }
        }
    }
}

/// `HTTPResponse._read_status`: the version and the three-digit code.
fn read_status(fp: &mut BufferedReader<&mut dyn Connection>) -> Result<(String, i64), Failure> {
    let raw = fp.readline(httpmsg::MAX_LINE + 1).map_err(|e| Failure::Io(e, Operation::Read))?;
    if raw.len() > httpmsg::MAX_LINE {
        return Err(http_exception(httpmsg::line_too_long("status line")));
    }
    if raw.is_empty() {
        return Err(Failure::Py(PyErr::new(Exc::OSError, "Remote end closed connection without response")));
    }
    let line = latin1(&raw);
    let words = text::split_ws_max(&line, 2);
    let (version, status) = match words.as_slice() {
        [version, status, _] => (*version, *status),
        _ => match text::split_ws_max(&line, 1).as_slice() {
            [version, status] => (*version, *status),
            _ => ("", ""),
        },
    };
    let bad = || http_exception(line.clone());
    if !version.starts_with("HTTP/") {
        return Err(bad());
    }
    match int::parse_int(status) {
        Ok(Value::Int(code)) if (100..=999).contains(&code) => Ok((version.to_owned(), code)),
        _ => Err(bad()),
    }
}

/// `HTTPResponse._check_close`: whether the server ends the connection after this response.
fn check_close(headers: &Headers, http11: bool) -> bool {
    let connection = headers.get("connection").filter(|v| !v.is_empty());
    if http11 {
        return connection.is_some_and(|v| text::lower(v).contains("close"));
    }
    if headers.get("keep-alive").is_some_and(|v| !v.is_empty()) {
        return false;
    }
    if connection.is_some_and(|v| text::lower(v).contains("keep-alive")) {
        return false;
    }
    !headers.get("proxy-connection").is_some_and(|v| !v.is_empty() && text::lower(v).contains("keep-alive"))
}

/// `http.client` refuses a request target with controls or spaces, then one that is not
/// ASCII, before connecting.
fn request_line(path: &str) -> PyResult<String> {
    if let Some(bad) = path.chars().find(|&c| c <= ' ' || c == '\u{7f}') {
        return Err(PyErr::new(
            Exc::HTTPException,
            format!(
                "URL can't contain control characters. {} (found at least {})",
                text::repr_str(path),
                text::repr_str(&bad.to_string())
            ),
        ));
    }
    let request = format!("GET {path} HTTP/1.1");
    if let Some(start) = request.chars().position(|c| !c.is_ascii()) {
        let run = request.chars().skip(start).take_while(|c| !c.is_ascii()).count();
        let message = if run == 1 {
            let bad = u32::from(request.chars().nth(start).unwrap_or_default());
            let escaped = match bad {
                0..=0xff => format!("\\x{bad:02x}"),
                0x100..=0xffff => format!("\\u{bad:04x}"),
                _ => format!("\\U{bad:08x}"),
            };
            format!("'ascii' codec can't encode character '{escaped}' in position {start}: ordinal not in range(128)")
        } else {
            format!(
                "'ascii' codec can't encode characters in position {start}-{}: ordinal not in range(128)",
                start + run - 1
            )
        };
        return Err(PyErr::new(Exc::UnicodeEncodeError, message));
    }
    Ok(request)
}

/// What one hop produced.
enum Hop {
    Done(Fetched),
    Redirect(String),
}

/// `retrieve(url, allowed_hosts, max_bytes=...)` over the operating system's network.
pub fn retrieve(url: &str, allowed_hosts: &HashSet<String>, max_bytes: i64) -> PyResult<Fetched> {
    retrieve_with(&SystemNetwork, url, allowed_hosts, TIMEOUT, max_bytes)
}

/// `retrieve` over a given network: at most four redirects, each to a registered host
/// at public addresses, never from HTTPS to HTTP; a 200 response of at most `max_bytes`
/// identity-encoded bytes within `timeout` of the request.
pub fn retrieve_with(
    network: &dyn Network,
    url: &str,
    allowed_hosts: &HashSet<String>,
    timeout: Duration,
    max_bytes: i64,
) -> PyResult<Fetched> {
    let mut current = normalized_url(&Value::from(url))?;
    for hop in 0..=MAX_REDIRECTS {
        let parsed = urlsplit(&current)?;
        let Some(host) = parsed.hostname().filter(|host| allowed_hosts.contains(host)) else {
            return Err(PyErr::value("Redirect host is outside the fixed source registry"));
        };
        let https = parsed.scheme == "https";
        let port = match parsed.port()? {
            Some(port) if port != 0 => u16::try_from(port).map_err(|_| PyErr::value("Port out of range 0-65535"))?,
            _ if https => 443,
            _ => 80,
        };
        let addresses = network.public_addresses(&host, port)?;
        let address = &addresses[0];
        let deadline = Instant::now() + timeout;
        let mut path = if parsed.path.is_empty() { "/".to_owned() } else { parsed.path.clone() };
        if !parsed.query.is_empty() {
            path = format!("{path}?{}", parsed.query);
        }
        let request = request_line(&path)?;
        let message = format!(
            "{request}\r\nHost: {}\r\nUser-Agent: {USER_AGENT}\r\nAccept: {ACCEPT}\r\nAccept-Encoding: identity\r\n\r\n",
            parsed.netloc
        );
        let mut connection = network.connect(https, &host, address, port, timeout)?;
        let tls = https.then_some(host.as_str());
        let outcome = exchange(connection.as_mut(), message.as_bytes(), &current, https, hop, deadline, max_bytes);
        drop(connection);
        match outcome {
            Ok(Hop::Done(fetched)) => return Ok(fetched),
            Ok(Hop::Redirect(destination)) => current = destination,
            Err(Failure::Py(error)) => return Err(error),
            Err(Failure::Io(error, operation)) => return Err(socket_error(&error, tls.map(|host| (operation, host)))),
        }
    }
    Err(PyErr::value("Source redirect limit exceeded"))
}

fn exchange(
    connection: &mut dyn Connection,
    message: &[u8],
    current: &str,
    https: bool,
    hop: usize,
    deadline: Instant,
    max_bytes: i64,
) -> Result<Hop, Failure> {
    connection.write_all(message).and_then(|()| connection.flush()).map_err(|e| Failure::Io(e, Operation::Write))?;
    let mut response = Response::begin(connection)?;
    if matches!(response.status, 301 | 302 | 303 | 307 | 308) {
        let location = response.headers.getheader("Location").filter(|l| !l.is_empty());
        let Some(location) = location.filter(|_| hop != MAX_REDIRECTS) else {
            return Err(PyErr::value("Source redirect limit or missing destination").into());
        };
        let destination = normalized_url(&Value::Str(urljoin(current, &location)?))?;
        if https && urlsplit(&destination)?.scheme != "https" {
            return Err(PyErr::value("Source redirect would downgrade HTTPS").into());
        }
        return Ok(Hop::Redirect(destination));
    }
    if response.status != 200 {
        return Err(PyErr::value(format!("Source returned HTTP {}", response.status)).into());
    }
    let too_large = || Failure::Py(PyErr::value("Source response exceeds the byte limit"));
    if let Some(declared) = response.headers.getheader("Content-Length").filter(|d| !d.is_empty()) {
        if !int::latin1_isdigit(&declared) {
            return Err(too_large());
        }
        let over = match int::parse_int(&declared)? {
            Value::Int(n) => n > max_bytes,
            _ => true,
        };
        if over {
            return Err(too_large());
        }
    }
    let mut body = Vec::new();
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(PyErr::value("Source response exceeded the time limit").into());
        }
        // A response the server closes after has been handed from the connection to the
        // response object, so `connection.sock` is gone and the socket keeps its timeout.
        if !response.will_close {
            response.set_read_timeout(remaining).map_err(|e| Failure::Io(e, Operation::Read))?;
        }
        let wanted = (max_bytes + 1 - body.len() as i64).min(65536);
        let chunk = response.read1(i128::from(wanted))?;
        if chunk.is_empty() {
            break;
        }
        body.extend_from_slice(&chunk);
        if body.len() as i64 > max_bytes {
            return Err(too_large());
        }
    }
    let encoding = text::lower(
        &response
            .headers
            .getheader("Content-Encoding")
            .filter(|e| !e.is_empty())
            .unwrap_or_else(|| "identity".to_owned()),
    );
    if !encoding.is_empty() && encoding != "identity" {
        // A server that disregards identity must not trigger unbounded decompression.
        return Err(PyErr::value(format!(
            "Unsupported source content encoding: {}",
            text::prefix_chars(&encoding, 40)
        ))
        .into());
    }
    let header = |name: &str, default: &str, limit: usize| {
        let value = response.headers.getheader(name).filter(|v| !v.is_empty()).unwrap_or_else(|| default.to_owned());
        text::prefix_chars(&value, limit).to_owned()
    };
    Ok(Hop::Done(Fetched {
        content_type: header("Content-Type", "application/octet-stream", 200),
        etag: header("ETag", "", 512),
        last_modified: header("Last-Modified", "", 512),
        body,
        final_url: current.to_owned(),
        http_status: response.status,
    }))
}
