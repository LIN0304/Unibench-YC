//! `urllib.parse` of Python 3.13: `urlsplit` (with its WHATWG stripping, IPv6 bracket and
//! NFKC netloc checks), the `hostname`/`port`/userinfo properties, `urlunsplit`,
//! `urljoin`, `parse_qs` and `unquote`.

use super::ip::{IpAddress, ip_address};
use super::{PyErr, PyResult, text};
use indexmap::IndexMap;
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
    urlsplit_with(url, "")
}

/// `urlsplit(url, scheme)`: `scheme` applies when the URL names none.
pub fn urlsplit_with(url: &str, default_scheme: &str) -> PyResult<SplitResult> {
    // Leading C0 controls and spaces go; tabs and newlines go everywhere.
    let unsafe_byte = |c: &char| !matches!(c, '\t' | '\r' | '\n');
    let url: String = url.trim_start_matches(|c: char| c <= ' ').chars().filter(unsafe_byte).collect();
    let mut scheme: String = default_scheme.trim_matches(|c: char| c <= ' ').chars().filter(unsafe_byte).collect();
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

impl SplitResult {
    /// `_hostinfo`: the host (brackets removed) and the port text after the userinfo.
    fn hostinfo(&self) -> (&str, Option<&str>) {
        let hostinfo = self.netloc.rsplit_once('@').map_or(self.netloc.as_str(), |(_, host)| host);
        let (hostname, port) = match hostinfo.split_once('[') {
            Some((_, bracketed)) => {
                let (hostname, after) = bracketed.split_once(']').unwrap_or((bracketed, ""));
                (hostname, after.split_once(':').map_or("", |(_, port)| port))
            }
            None => hostinfo.split_once(':').unwrap_or((hostinfo, "")),
        };
        (hostname, (!port.is_empty()).then_some(port))
    }

    /// `.hostname`: lower-cased, except an IPv6 zone after `%`; `None` when empty.
    pub fn hostname(&self) -> Option<String> {
        let (hostname, _) = self.hostinfo();
        if hostname.is_empty() {
            return None;
        }
        let (host, zone) = hostname.split_once('%').map_or((hostname, None), |(h, z)| (h, Some(z)));
        let mut lowered = text::lower(host);
        if let Some(zone) = zone {
            lowered.push('%');
            lowered.push_str(zone);
        }
        Some(lowered)
    }

    /// `.port`: ASCII digits within 0-65535, or the `ValueError` Python raises.
    pub fn port(&self) -> PyResult<Option<u32>> {
        let Some(port) = self.hostinfo().1 else {
            return Ok(None);
        };
        if !port.bytes().all(|b| b.is_ascii_digit()) {
            return Err(PyErr::value(format!("Port could not be cast to integer value as {}", text::repr_str(port))));
        }
        match port.trim_start_matches('0').parse::<u32>() {
            Ok(value) if value <= 65535 => Ok(Some(value)),
            _ if port.bytes().all(|b| b == b'0') => Ok(Some(0)),
            _ => Err(PyErr::value("Port out of range 0-65535")),
        }
    }

    /// `(.username, .password)`: `None` without an `@`, the password `None` without `:`.
    pub fn userinfo(&self) -> (Option<&str>, Option<&str>) {
        match self.netloc.rsplit_once('@') {
            Some((userinfo, _)) => match userinfo.split_once(':') {
                Some((username, password)) => (Some(username), Some(password)),
                None => (Some(userinfo), None),
            },
            None => (None, None),
        }
    }
}

const USES_RELATIVE: [&str; 20] = [
    "", "ftp", "http", "gopher", "nntp", "imap", "wais", "file", "https", "shttp", "mms", "prospero", "rtsp", "rtsps",
    "rtspu", "sftp", "svn", "svn+ssh", "ws", "wss",
];
const USES_NETLOC: [&str; 27] = [
    "",
    "ftp",
    "http",
    "gopher",
    "nntp",
    "telnet",
    "imap",
    "wais",
    "file",
    "mms",
    "https",
    "shttp",
    "snews",
    "prospero",
    "rtsp",
    "rtsps",
    "rtspu",
    "rsync",
    "svn",
    "svn+ssh",
    "sftp",
    "nfs",
    "git",
    "git+ssh",
    "ws",
    "wss",
    "itms-services",
];
const USES_PARAMS: [&str; 16] = [
    "", "ftp", "hdl", "prospero", "http", "imap", "https", "shttp", "rtsp", "rtsps", "rtspu", "sip", "sips", "mms",
    "sftp", "tel",
];

/// `urlunsplit((scheme, netloc, path, query, fragment))`.
pub fn urlunsplit(scheme: &str, netloc: &str, path: &str, query: &str, fragment: &str) -> String {
    let mut url = path.to_owned();
    if !netloc.is_empty() {
        if !url.is_empty() && !url.starts_with('/') {
            url.insert(0, '/');
        }
        url = format!("//{netloc}{url}");
    } else if url.starts_with("//")
        || (!scheme.is_empty() && USES_NETLOC.contains(&scheme) && (url.is_empty() || url.starts_with('/')))
    {
        url = format!("//{url}");
    }
    if !scheme.is_empty() {
        url = format!("{scheme}:{url}");
    }
    if !query.is_empty() {
        url = format!("{url}?{query}");
    }
    if !fragment.is_empty() {
        url = format!("{url}#{fragment}");
    }
    url
}

/// `urlparse(url, scheme)`: `urlsplit` plus the `;params` of the last path segment.
fn urlparse(url: &str, default_scheme: &str) -> PyResult<(SplitResult, String)> {
    let mut split = urlsplit_with(url, default_scheme)?;
    let mut params = String::new();
    if USES_PARAMS.contains(&split.scheme.as_str()) && split.path.contains(';') {
        // `_splitparams`: the `;` searched from the last `/` onwards.
        let start = split.path.rfind('/').unwrap_or(0);
        if let Some(i) = split.path[start..].find(';').map(|i| i + start) {
            params = split.path[i + 1..].to_owned();
            split.path.truncate(i);
        }
    }
    Ok((split, params))
}

/// `urlunparse((scheme, netloc, path, params, query, fragment))`.
fn urlunparse(split: &SplitResult, params: &str) -> String {
    let path = if params.is_empty() { split.path.clone() } else { format!("{};{params}", split.path) };
    urlunsplit(&split.scheme, &split.netloc, &path, &split.query, &split.fragment)
}

/// `urljoin(base, url)` (RFC 3986 resolution as Python 3.13 implements it).
pub fn urljoin(base: &str, url: &str) -> PyResult<String> {
    if base.is_empty() {
        return Ok(url.to_owned());
    }
    if url.is_empty() {
        return Ok(base.to_owned());
    }
    let (b, bparams) = urlparse(base, "")?;
    let (mut u, mut params) = urlparse(url, &b.scheme)?;
    if u.scheme != b.scheme || !USES_RELATIVE.contains(&u.scheme.as_str()) {
        return Ok(url.to_owned());
    }
    if USES_NETLOC.contains(&u.scheme.as_str()) {
        if !u.netloc.is_empty() {
            return Ok(urlunparse(&u, &params));
        }
        u.netloc = b.netloc.clone();
    }
    if u.path.is_empty() && params.is_empty() {
        u.path = b.path.clone();
        params = bparams;
        if u.query.is_empty() {
            u.query = b.query.clone();
        }
        return Ok(urlunparse(&u, &params));
    }
    let mut base_parts: Vec<&str> = b.path.split('/').collect();
    if base_parts.last().is_some_and(|last| !last.is_empty()) {
        base_parts.pop();
    }
    let segments: Vec<&str> = if u.path.starts_with('/') {
        u.path.split('/').collect()
    } else {
        let mut segments = base_parts;
        segments.extend(u.path.split('/'));
        // Drop empty inner segments, which would rejoin as redundant slashes.
        if segments.len() > 2 {
            let last = segments.len() - 1;
            let inner: Vec<&str> = segments[1..last].iter().copied().filter(|s| !s.is_empty()).collect();
            let (first, tail) = (segments[0], segments[last]);
            segments = std::iter::once(first).chain(inner).chain(std::iter::once(tail)).collect();
        }
        segments
    };
    let mut resolved: Vec<&str> = Vec::new();
    for segment in &segments {
        match *segment {
            ".." => {
                resolved.pop();
            }
            "." => {}
            other => resolved.push(other),
        }
    }
    if segments.last().is_some_and(|last| *last == "." || *last == "..") {
        resolved.push("");
    }
    let joined = resolved.join("/");
    u.path = if joined.is_empty() { "/".to_owned() } else { joined };
    Ok(urlunparse(&u, &params))
}

/// `unquote_plus(s)`: `+` is a space, then `unquote`.
pub fn unquote_plus(s: &str) -> String {
    unquote(&s.replace('+', " "))
}

/// `parse_qs(qs)` with its defaults: blank values dropped, `&` separated, names and
/// values unquoted with `unquote_plus`, in first-seen order.
pub fn parse_qs(qs: &str) -> IndexMap<String, Vec<String>> {
    let mut parsed: IndexMap<String, Vec<String>> = IndexMap::new();
    for field in qs.split('&').filter(|field| !field.is_empty()) {
        let (name, value) = field.split_once('=').unwrap_or((field, ""));
        if !value.is_empty() {
            parsed.entry(unquote_plus(name)).or_default().push(unquote_plus(value));
        }
    }
    parsed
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
    fn joins_rfc3986_references_like_python() {
        // RFC 3986 section 5.4 examples, with Python's results (which differ for "g:h").
        for (reference, expected) in [
            ("g:h", "g:h"),
            ("g", "http://a/b/c/g"),
            ("./g", "http://a/b/c/g"),
            ("g/", "http://a/b/c/g/"),
            ("/g", "http://a/g"),
            ("//g", "http://g"),
            ("?y", "http://a/b/c/d;p?y"),
            ("g?y", "http://a/b/c/g?y"),
            ("#s", "http://a/b/c/d;p?q#s"),
            ("g#s", "http://a/b/c/g#s"),
            ("g?y#s", "http://a/b/c/g?y#s"),
            (";x", "http://a/b/c/;x"),
            ("g;x", "http://a/b/c/g;x"),
            ("g;x?y#s", "http://a/b/c/g;x?y#s"),
            ("", "http://a/b/c/d;p?q"),
            (".", "http://a/b/c/"),
            ("./", "http://a/b/c/"),
            ("..", "http://a/b/"),
            ("../", "http://a/b/"),
            ("../g", "http://a/b/g"),
            ("../..", "http://a/"),
            ("../../", "http://a/"),
            ("../../g", "http://a/g"),
            ("../../../g", "http://a/g"),
            ("../../../../g", "http://a/g"),
            ("/./g", "http://a/g"),
            ("/../g", "http://a/g"),
            ("g.", "http://a/b/c/g."),
            (".g", "http://a/b/c/.g"),
            ("g..", "http://a/b/c/g.."),
            ("..g", "http://a/b/c/..g"),
            ("./../g", "http://a/b/g"),
            ("./g/.", "http://a/b/c/g/"),
            ("g/./h", "http://a/b/c/g/h"),
            ("g/../h", "http://a/b/c/h"),
            ("g;x=1/./y", "http://a/b/c/g;x=1/y"),
            ("g;x=1/../y", "http://a/b/c/y"),
            ("http:g", "http://a/b/c/g"),
        ] {
            assert_eq!(urljoin("http://a/b/c/d;p?q", reference).unwrap(), expected, "{reference}");
        }
    }

    #[test]
    fn parses_queries_like_python() {
        let parsed = parse_qs("a=1&b=&c&a=2&d=%C3%A9+x&=v&e=%zz");
        let expected: Vec<(&str, Vec<&str>)> =
            vec![("a", vec!["1", "2"]), ("d", vec!["é x"]), ("", vec!["v"]), ("e", vec!["%zz"])];
        let actual: Vec<(&str, Vec<&str>)> =
            parsed.iter().map(|(k, v)| (k.as_str(), v.iter().map(String::as_str).collect())).collect();
        assert_eq!(actual, expected);
    }

    #[test]
    fn reads_host_port_and_userinfo_like_python() {
        let split = urlsplit("https://User:pw@Host.EXAMPLE:0443/p").unwrap();
        assert_eq!(split.hostname().as_deref(), Some("host.example"));
        assert_eq!(split.port().unwrap(), Some(443));
        assert_eq!(split.userinfo(), (Some("User"), Some("pw")));
        assert_eq!(urlsplit("http://h:99999/").unwrap().port().unwrap_err().msg, "Port out of range 0-65535");
        assert_eq!(
            urlsplit("http://h:8a/").unwrap().port().unwrap_err().msg,
            "Port could not be cast to integer value as '8a'"
        );
        assert_eq!(urlsplit("http://[fe80::1%Eth0]/").unwrap().hostname().as_deref(), Some("fe80::1%Eth0"));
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
