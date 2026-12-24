//! The public-network boundary of source retrieval, over a scripted network: address
//! checks, redirect rules, byte and encoding bounds, and CPython's response framing.

use std::collections::{HashSet, VecDeque};
use std::io::{self, Cursor, Read, Write};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use unibench::backend::fetcher::{Connection, Fetched, Network, TIMEOUT, check_public_addresses, retrieve_with};
use unibench::py::{Exc, PyResult};

const PUBLIC: &str = "93.184.216.34";
const REQUEST_HEADERS: &str = "User-Agent: UniBench-Local-Source-Monitor/1.0 (+source-verification)\r\n\
    Accept: text/html,application/json,text/plain,application/pdf;q=0.9,*/*;q=0.5\r\n\
    Accept-Encoding: identity\r\n\r\n";

/// What the scripted network saw.
#[derive(Default)]
struct Log {
    connects: Vec<(bool, String, String, u16, Duration)>,
    requests: Vec<Vec<u8>>,
    closed: usize,
}

/// Resolves every host to fixed addresses and answers each connection with the next
/// scripted response.
struct Scripted {
    addresses: Vec<String>,
    responses: Mutex<VecDeque<Vec<u8>>>,
    log: Arc<Mutex<Log>>,
}

struct Stream {
    input: Cursor<Vec<u8>>,
    output: Vec<u8>,
    log: Arc<Mutex<Log>>,
}

impl Read for Stream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.input.read(buf)
    }
}

impl Write for Stream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.output.extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Connection for Stream {
    fn set_read_timeout(&mut self, _timeout: Duration) -> io::Result<()> {
        Ok(())
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        let mut log = self.log.lock().unwrap();
        log.requests.push(std::mem::take(&mut self.output));
        log.closed += 1;
    }
}

impl Network for Scripted {
    fn resolve(&self, _host: &str, _port: u16) -> io::Result<Vec<String>> {
        Ok(self.addresses.clone())
    }

    fn connect(
        &self,
        https: bool,
        host: &str,
        address: &str,
        port: u16,
        timeout: Duration,
    ) -> PyResult<Box<dyn Connection>> {
        self.log.lock().unwrap().connects.push((https, host.to_owned(), address.to_owned(), port, timeout));
        let response = self.responses.lock().unwrap().pop_front().expect("a scripted response for every connection");
        Ok(Box::new(Stream { input: Cursor::new(response), output: Vec::new(), log: Arc::clone(&self.log) }))
    }
}

fn hosts(names: &[&str]) -> HashSet<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

/// Retrieve `url` from `source.example` over scripted responses, with a timeout.
fn fetch_within(responses: &[&[u8]], url: &str, timeout: Duration, max_bytes: i64) -> (PyResult<Fetched>, Log) {
    let network = Scripted {
        addresses: vec![PUBLIC.to_owned()],
        responses: Mutex::new(responses.iter().map(|response| response.to_vec()).collect()),
        log: Arc::default(),
    };
    let result = retrieve_with(&network, url, &hosts(&["source.example"]), timeout, max_bytes);
    let log = std::mem::take(&mut *network.log.lock().unwrap());
    (result, log)
}

fn fetch(responses: &[&[u8]], max_bytes: i64) -> (PyResult<Fetched>, Log) {
    fetch_within(responses, "https://source.example/report", TIMEOUT, max_bytes)
}

/// `str(error)` of a refused retrieval, with its class.
fn refusal(result: PyResult<Fetched>) -> (Exc, String) {
    let error = result.expect_err("the retrieval is refused");
    (error.exc, error.msg)
}

#[test]
fn dns_rejects_loopback_private_reserved_and_mixed_answers() {
    for addresses in
        [vec!["127.0.0.1"], vec!["10.0.0.1"], vec!["169.254.169.254"], vec!["::1"], vec![PUBLIC, "192.168.1.1"]]
    {
        let answers = Ok(addresses.iter().map(|address| (*address).to_owned()).collect());
        let error = check_public_addresses("source.example", answers).expect_err("non-public answers are refused");
        assert_eq!(
            (error.exc, error.msg.as_str()),
            (Exc::ValueError, "Source address is not a public network destination")
        );
    }
    let empty = check_public_addresses("source.example", Ok(Vec::new())).unwrap_err();
    assert_eq!(empty.msg, "Source address is not a public network destination");
    let failed = check_public_addresses("source.example", Err(io::Error::other("lookup failed"))).unwrap_err();
    assert_eq!((failed.exc, failed.msg.as_str()), (Exc::ValueError, "DNS lookup failed for source.example"));
}

#[test]
fn public_address_is_returned_once_for_pinned_connection() {
    let answers = Ok(vec![PUBLIC.to_owned(), PUBLIC.to_owned()]);
    assert_eq!(check_public_addresses("source.example", answers).unwrap(), vec![PUBLIC.to_owned()]);
}

#[test]
fn redirect_to_unregistered_host_cannot_be_fetched() {
    let (result, log) =
        fetch(&[b"HTTP/1.1 302 Found\r\nLocation: https://other.example/\r\nContent-Length: 0\r\n\r\n"], 64);
    assert_eq!(refusal(result), (Exc::ValueError, "Redirect host is outside the fixed source registry".to_owned()));
    assert_eq!(log.connects, vec![(true, "source.example".to_owned(), PUBLIC.to_owned(), 443, TIMEOUT)]);
    assert_eq!(log.closed, 1);
}

#[test]
fn https_redirect_cannot_downgrade_security() {
    let (result, _) = fetch(&[b"HTTP/1.1 302 Found\r\nLocation: http://source.example/\r\n\r\n"], 64);
    assert_eq!(refusal(result).1, "Source redirect would downgrade HTTPS");
}

#[test]
fn response_size_and_encoding_are_bounded() {
    let cases: [(&[u8], &str); 4] = [
        (b"HTTP/1.1 200 OK\r\nContent-Length: 999\r\n\r\n", "Source response exceeds the byte limit"),
        (b"HTTP/1.1 200 OK\r\n\r\n12345", "Source response exceeds the byte limit"),
        (b"HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\n\r\nabc", "Unsupported source content encoding: gzip"),
        (b"HTTP/1.1 200 OK\r\nContent-Encoding: X-GZIP\r\n\r\nabc", "Unsupported source content encoding: x-gzip"),
    ];
    for (response, message) in cases {
        let (result, log) = fetch(&[response], 4);
        assert_eq!(refusal(result), (Exc::ValueError, message.to_owned()));
        assert_eq!(log.closed, 1);
    }
    let (exact, _) = fetch(&[b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nContent-Encoding: Identity\r\n\r\n1234"], 4);
    assert_eq!(exact.unwrap().body, b"1234");
}

#[test]
fn request_and_recorded_fields_follow_the_fixed_contract() {
    let long_etag = "e".repeat(600);
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nETag: {long_etag}\r\nContent-Length: 5\r\n\r\nhello"
    );
    let (result, log) = fetch_within(&[response.as_bytes()], "https://SOURCE.example/report?x=1#part", TIMEOUT, 1024);
    let fetched = result.unwrap();
    assert_eq!(fetched.body, b"hello");
    assert_eq!(fetched.final_url, "https://source.example/report?x=1");
    assert_eq!(fetched.http_status, 200);
    assert_eq!(fetched.content_type, "text/html; charset=utf-8");
    assert_eq!(fetched.etag, "e".repeat(512));
    assert_eq!(fetched.last_modified, "");
    let expected = format!("GET /report?x=1 HTTP/1.1\r\nHost: source.example\r\n{REQUEST_HEADERS}");
    assert_eq!(String::from_utf8(log.requests[0].clone()).unwrap(), expected);

    let (plain, log) = fetch_within(&[b"HTTP/1.0 200 OK\r\n\r\nbody"], "http://source.example", TIMEOUT, 1024);
    let plain = plain.unwrap();
    assert_eq!(
        (plain.content_type.as_str(), plain.final_url.as_str()),
        ("application/octet-stream", "http://source.example/")
    );
    assert_eq!(log.connects, vec![(false, "source.example".to_owned(), PUBLIC.to_owned(), 80, TIMEOUT)]);
}

#[test]
fn redirects_are_followed_within_the_registry_and_limit() {
    let (result, log) = fetch(
        &[b"HTTP/1.1 301 Moved\r\nLocation: /final?v=2\r\nContent-Length: 0\r\n\r\n", b"HTTP/1.0 200 OK\r\n\r\ndone"],
        64,
    );
    let fetched = result.unwrap();
    assert_eq!(
        (fetched.body.as_slice(), fetched.final_url.as_str()),
        (&b"done"[..], "https://source.example/final?v=2")
    );
    assert_eq!((log.connects.len(), log.closed), (2, 2));
    assert!(log.requests[1].starts_with(b"GET /final?v=2 HTTP/1.1\r\n"));

    let hop: &[u8] = b"HTTP/1.1 307 Temporary Redirect\r\nLocation: /next\r\n\r\n";
    let (result, log) = fetch(&[hop; 5], 64);
    assert_eq!(refusal(result).1, "Source redirect limit or missing destination");
    assert_eq!(log.connects.len(), 5);

    let (missing, _) = fetch(&[b"HTTP/1.1 302 Found\r\nLocation: \r\n\r\n"], 64);
    assert_eq!(refusal(missing).1, "Source redirect limit or missing destination");
    let (status, _) = fetch(&[b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n"], 64);
    assert_eq!(refusal(status).1, "Source returned HTTP 404");
}

#[test]
fn chunked_bodies_interim_responses_and_declared_lengths_follow_http_client() {
    let chunked: &[u8] =
        b"HTTP/1.1 200 OK\r\nTransfer-Encoding: Chunked\r\n\r\n5;ext=1\r\nhello\r\n0x6\r\n world\r\n0\r\nX-Trailer: 1\r\n\r\n";
    assert_eq!(fetch(&[chunked], 64).0.unwrap().body, b"hello world");
    let interim: &[u8] = b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok";
    assert_eq!(fetch(&[interim], 64).0.unwrap().body, b"ok");
    let endless = [b"HTTP/1.1 100 Continue\r\n\r\n".repeat(100), b"HTTP/1.1 200 OK\r\n\r\nok".to_vec()].concat();
    assert_eq!(
        refusal(fetch(&[&endless], 64).0),
        (Exc::HTTPException, "got more than 100 interim responses".to_owned())
    );

    let cases: [(&[u8], Exc, &str); 4] = [
        (
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n",
            Exc::HTTPException,
            "IncompleteRead(0 bytes read)",
        ),
        (
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhel",
            Exc::HTTPException,
            "IncompleteRead(0 bytes read)",
        ),
        (
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello",
            Exc::HTTPException,
            "IncompleteRead(0 bytes read, 2 more expected)",
        ),
        (
            b"HTTP/1.1 200 OK\r\nContent-Length: \xb2\r\n\r\n",
            Exc::ValueError,
            "invalid literal for int() with base 10: '\u{b2}'",
        ),
    ];
    for (response, exc, message) in cases {
        assert_eq!(refusal(fetch(&[response], 64).0), (exc, message.to_owned()));
    }
    let twice: &[u8] = b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\nok";
    assert_eq!(refusal(fetch(&[twice], 64).0).1, "Source response exceeds the byte limit");
}

#[test]
fn malformed_status_lines_and_header_blocks_are_refused() {
    let long_header = [b"HTTP/1.1 200 OK\r\nX: ".to_vec(), vec![b'a'; 65534], b"\r\n\r\n".to_vec()].concat();
    let headers =
        |count: usize| [b"HTTP/1.1 200 OK\r\n".to_vec(), b"X: 1\r\n".repeat(count), b"\r\nok".to_vec()].concat();
    let cases: [(&[u8], Exc, &str); 7] = [
        (b"", Exc::OSError, "Remote end closed connection without response"),
        (b"ICY 200 OK\r\n\r\n", Exc::HTTPException, "ICY 200 OK\r\n"),
        (b"HTTP/1.1 abc OK\r\n\r\n", Exc::HTTPException, "HTTP/1.1 abc OK\r\n"),
        (b"HTTP/1.1 99 OK\r\n\r\n", Exc::HTTPException, "HTTP/1.1 99 OK\r\n"),
        (b"HTTP/2 200 OK\r\n\r\n", Exc::HTTPException, "HTTP/2"),
        (&long_header, Exc::HTTPException, "got more than 65536 bytes when reading header line"),
        (&headers(100), Exc::HTTPException, "got more than 100 headers"),
    ];
    for (response, exc, message) in cases {
        assert_eq!(refusal(fetch(&[response], 64).0), (exc, message.to_owned()));
    }
    assert_eq!(fetch(&[&headers(99)], 64).0.unwrap().body, b"ok");
    let two_words: &[u8] = b"HTTP/1.1  200\r\nContent-Length: 2\r\n\r\nok";
    assert_eq!(fetch(&[two_words], 64).0.unwrap().http_status, 200);
}

#[test]
fn request_targets_are_validated_before_connecting() {
    let (spaced, log) = fetch_within(&[], "https://source.example/a b", TIMEOUT, 64);
    assert_eq!(
        refusal(spaced),
        (Exc::HTTPException, "URL can't contain control characters. '/a b' (found at least ' ')".to_owned())
    );
    assert!(log.connects.is_empty());
    let (accented, log) = fetch_within(&[], "https://source.example/\u{e9}", TIMEOUT, 64);
    assert_eq!(
        refusal(accented),
        (
            Exc::UnicodeEncodeError,
            "'ascii' codec can't encode character '\\xe9' in position 5: ordinal not in range(128)".to_owned()
        )
    );
    assert!(log.connects.is_empty());
    let (unregistered, log) = fetch_within(&[], "https://elsewhere.example/", TIMEOUT, 64);
    assert_eq!(refusal(unregistered).1, "Redirect host is outside the fixed source registry");
    assert!(log.connects.is_empty());
}

#[test]
fn the_response_deadline_is_enforced() {
    let (result, log) = fetch_within(
        &[b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok"],
        "https://source.example/",
        Duration::ZERO,
        64,
    );
    assert_eq!(refusal(result).1, "Source response exceeded the time limit");
    assert_eq!(log.closed, 1);
}
