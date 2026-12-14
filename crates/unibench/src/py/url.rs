//! `urllib.parse` of Python 3.13: `urlsplit` (with its WHATWG stripping, IPv6 bracket and
//! NFKC netloc checks) and `unquote`.

use super::ip::{IpAddress, ip_address};
use super::{PyErr, PyResult};
use regex::Regex;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

/// `urlsplit()`'s five components.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SplitResult {
    pub scheme: String,
    pub netloc: String,
    pub path: String,
    pub query: String,
    pub fragment: String,
}

const SCHEME_CHARS: &str = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-.";

static IPV_FUTURE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[vV][a-fA-F0-9]+\..+\z").unwrap());

/// `urlsplit(url)` with the default scheme `''` and fragments allowed.
pub fn urlsplit(url: &str) -> PyResult<SplitResult> {
    // Leading C0 controls and spaces go; tabs and newlines go everywhere.
    let url: String =
        url.trim_start_matches(|c: char| c <= ' ').chars().filter(|c| !matches!(c, '\t' | '\r' | '\n')).collect();
    let mut scheme = String::new();
    let mut rest = url.as_str();
    if let Some(i) = url.find(':')
        && i > 0
        && url.starts_with(|c: char| c.is_ascii_alphabetic())
        && url[..i].chars().all(|c| SCHEME_CHARS.contains(c))
    {
        scheme = url[..i].to_ascii_lowercase();
        rest = &url[i + 1..];
    }
    let mut netloc = String::new();
    if let Some(after) = rest.strip_prefix("//") {
        let end = after.find(['/', '?', '#']).unwrap_or(after.len());
        netloc = after[..end].to_owned();
        rest = &after[end..];
        let (open, close) = (netloc.contains('['), netloc.contains(']'));
        if open != close {
            return Err(PyErr::value("Invalid IPv6 URL"));
        }
        if open {
            check_bracketed_netloc(&netloc)?;
        }
    }
    let (rest, fragment) = rest.split_once('#').unwrap_or((rest, ""));
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    check_netloc(&netloc)?;
    Ok(SplitResult { scheme, netloc, path: path.to_owned(), query: query.to_owned(), fragment: fragment.to_owned() })
}

/// `_check_bracketed_netloc`: nothing may precede `[` or follow `]` but a port.
fn check_bracketed_netloc(netloc: &str) -> PyResult<()> {
    let host_and_port = netloc.rsplit_once('@').map_or(netloc, |(_, host)| host);
    let hostname = match host_and_port.split_once('[') {
        Some((before, bracketed)) => {
            if !before.is_empty() {
                return Err(PyErr::value("Invalid IPv6 URL"));
            }
            let (hostname, port) = bracketed.split_once(']').unwrap_or((bracketed, ""));
            if !port.is_empty() && !port.starts_with(':') {
                return Err(PyErr::value("Invalid IPv6 URL"));
            }
            hostname
        }
        None => host_and_port.split_once(':').map_or(host_and_port, |(host, _)| host),
    };
    if hostname.starts_with(['v', 'V']) {
        if !IPV_FUTURE.is_match(hostname) {
            return Err(PyErr::value("IPvFuture address is invalid"));
        }
        return Ok(());
    }
    match ip_address(hostname)? {
        IpAddress::V4(_) => Err(PyErr::value("An IPv4 address cannot be in brackets")),
        IpAddress::V6(..) => Ok(()),
    }
}

/// `_checknetloc`: a non-ASCII netloc may not gain URL delimiters under NFKC.
fn check_netloc(netloc: &str) -> PyResult<()> {
    if netloc.is_ascii() {
        return Ok(());
    }
    let stripped: String = netloc.chars().filter(|c| !matches!(c, '@' | ':' | '#' | '?')).collect();
    let normalized: String = stripped.nfkc().collect();
    if stripped != normalized && normalized.contains(['/', '?', '#', '@', ':']) {
        return Err(PyErr::value(format!("netloc '{netloc}' contains invalid characters under NFKC normalization")));
    }
    Ok(())
}

/// `unquote(s)`: each run of ASCII characters has its `%XX` escapes decoded as UTF-8
/// (invalid sequences become U+FFFD); other characters pass through unchanged.
pub fn unquote(s: &str) -> String {
    if !s.contains('%') {
        return s.to_owned();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while !rest.is_empty() {
        let ascii = rest.bytes().take_while(u8::is_ascii).count();
        if ascii > 0 {
            out.push_str(&String::from_utf8_lossy(&unquote_to_bytes(&rest[..ascii])));
            rest = &rest[ascii..];
        } else {
            let other = rest.find(|c: char| c.is_ascii()).unwrap_or(rest.len());
            out.push_str(&rest[..other]);
            rest = &rest[other..];
        }
    }
    out
}

/// `unquote_to_bytes` for ASCII text: `%` plus two hex digits is a byte; anything else
/// after `%` stays literal.
fn unquote_to_bytes(s: &str) -> Vec<u8> {
    let mut bits = s.split('%');
    let mut out = bits.next().unwrap_or_default().as_bytes().to_vec();
    for bit in bits {
        let bytes = bit.as_bytes();
        match bytes {
            [a, b, tail @ ..] if a.is_ascii_hexdigit() && b.is_ascii_hexdigit() => {
                out.push(hex_value(*a) << 4 | hex_value(*b));
                out.extend_from_slice(tail);
            }
            _ => {
                out.push(b'%');
                out.extend_from_slice(bytes);
            }
        }
    }
    out
}

fn hex_value(digit: u8) -> u8 {
    match digit {
        b'0'..=b'9' => digit - b'0',
        b'a'..=b'f' => digit - b'a' + 10,
        _ => digit - b'A' + 10,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(url: &str) -> (String, String, String, String, String) {
        let r = urlsplit(url).unwrap();
        (r.scheme, r.netloc, r.path, r.query, r.fragment)
    }

    #[test]
    fn splits_like_python() {
        let s = |a: &str| a.to_owned();
        assert_eq!(
            split("HTTPS://Example.com:80/a/b?x=1#frag"),
            (s("https"), s("Example.com:80"), s("/a/b"), s("x=1"), s("frag"))
        );
        assert_eq!(split("docs/a.md#part"), (s(""), s(""), s("docs/a.md"), s(""), s("part")));
        assert_eq!(split(" \x01//host/p"), (s(""), s("host"), s("/p"), s(""), s("")));
        assert_eq!(split("a/b:c"), (s(""), s(""), s("a/b:c"), s(""), s("")));
        assert_eq!(split("1a:b"), (s(""), s(""), s("1a:b"), s(""), s("")));
        assert_eq!(split("mailto:x@y"), (s("mailto"), s(""), s("x@y"), s(""), s("")));
        assert_eq!(split("ht\ttp://h\n/x"), (s("http"), s("h"), s("/x"), s(""), s("")));
        assert_eq!(split("http://[::1]:8/x"), (s("http"), s("[::1]:8"), s("/x"), s(""), s("")));
        assert_eq!(urlsplit("http://[::1/x").unwrap_err().msg, "Invalid IPv6 URL");
        assert_eq!(urlsplit("http://[1.2.3.4]/").unwrap_err().msg, "An IPv4 address cannot be in brackets");
        assert_eq!(urlsplit("http://[v1.x]/").map(|r| r.netloc), Ok(s("[v1.x]")));
        assert_eq!(urlsplit("http://[vz]/").unwrap_err().msg, "IPvFuture address is invalid");
        assert_eq!(urlsplit("http://[::1]x/").unwrap_err().msg, "Invalid IPv6 URL");
        assert_eq!(
            urlsplit("http://a\u{2100}b/").unwrap_err().msg,
            "netloc 'a\u{2100}b' contains invalid characters under NFKC normalization"
        );
    }

    #[test]
    fn unquotes_like_python() {
        assert_eq!(unquote("a%20b%zz%4"), "a b%zz%4");
        assert_eq!(unquote("%E2%82%AC"), "\u{20AC}");
        assert_eq!(unquote("%E2%82"), "\u{FFFD}");
        assert_eq!(unquote("%E2\u{e9}%82%AC"), "\u{FFFD}\u{e9}\u{FFFD}\u{FFFD}");
        assert_eq!(unquote("%ed%a0%80"), "\u{FFFD}\u{FFFD}\u{FFFD}");
        assert_eq!(unquote("no escapes"), "no escapes");
    }
}
