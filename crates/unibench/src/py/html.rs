//! A port of CPython 3.13's `html.parser.HTMLParser` (with `convert_charrefs=True`) and of
//! `html.unescape`.
//!
//! Callers join the text chunks this parser reports with spaces, so the chunk boundaries
//! matter as much as the text: `goahead` below follows CPython's state machine branch by
//! branch, and the tag-scanning regular expressions (`locatetagend`, `attrfind_tolerant`)
//! are matched procedurally with the same backtracking outcome.

use super::entities::HTML5;
use super::{PyResult, int_from_ascii_digits, text};
use std::borrow::Cow;

/// Attribute list as `HTMLParser` reports it: lower-cased names, values unescaped,
/// `None` for attributes without a value.
pub type Attrs = Vec<(String, Option<String>)>;

/// The `handle_*` methods a subclass overrides. Errors abort parsing like a Python raise.
pub trait Handler {
    fn handle_starttag(&mut self, _tag: &str, _attrs: &Attrs) -> PyResult<()> {
        Ok(())
    }
    fn handle_endtag(&mut self, _tag: &str) -> PyResult<()> {
        Ok(())
    }
    fn handle_data(&mut self, _data: &str) -> PyResult<()> {
        Ok(())
    }
}

/// `attrs` as a lookup, like `dict(attrs)` (a repeated attribute keeps its last value).
pub fn attr<'a>(attrs: &'a Attrs, name: &str) -> Option<&'a Option<String>> {
    attrs.iter().rev().find(|(k, _)| k == name).map(|(_, v)| v)
}

/// `dict(attrs).get(name)` flattened: `None` when absent or valueless.
pub fn attr_value<'a>(attrs: &'a Attrs, name: &str) -> Option<&'a str> {
    attr(attrs, name).and_then(|v| v.as_deref())
}

const CDATA_CONTENT_ELEMENTS: [&str; 6] = ["script", "style", "xmp", "iframe", "noembed", "noframes"];
const RCDATA_CONTENT_ELEMENTS: [&str; 2] = ["textarea", "title"];

#[inline]
fn is_html_ws(c: u8) -> bool {
    matches!(c, b'\t' | b'\n' | b'\r' | 0x0c | b' ')
}

/// `<[a-zA-Z]`
fn starttagopen(b: &[u8], i: usize) -> bool {
    b.get(i) == Some(&b'<') && b.get(i + 1).is_some_and(u8::is_ascii_alphabetic)
}

/// `</[a-zA-Z]`
fn endtagopen(b: &[u8], i: usize) -> bool {
    b[i..].starts_with(b"</") && b.get(i + 2).is_some_and(u8::is_ascii_alphabetic)
}

/// `tagfind_tolerant`: `([a-zA-Z][^\t\n\r\f />]*)(?:[\t\n\r\f ]|/(?!>))*` at `p`.
/// Returns the end of the tag name and the end of the whole match.
fn tagfind(b: &[u8], p: usize) -> (usize, usize) {
    let n = b.len();
    let mut q = p + 1;
    while q < n && !is_html_ws(b[q]) && b[q] != b'/' && b[q] != b'>' {
        q += 1;
    }
    let name_end = q;
    loop {
        if q < n && (is_html_ws(b[q]) || (b[q] == b'/' && b.get(q + 1) != Some(&b'>'))) {
            q += 1;
        } else {
            break;
        }
    }
    (name_end, q)
}

/// The value alternatives `'[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*` at `s`.
fn value_at(b: &[u8], s: usize) -> Option<usize> {
    let n = b.len();
    if s < n && (b[s] == b'\'' || b[s] == b'"') {
        let quote = b[s];
        return b[s + 1..].iter().position(|&c| c == quote).map(|off| s + 1 + off + 1);
    }
    let mut t = s;
    while t < n && b[t] != b'>' && !is_html_ws(b[t]) {
        t += 1;
    }
    Some(t)
}

/// The optional value indicator `[\t\n\r\f ]*=[\t\n\r\f ]*(value)` at `p`.
/// Returns the value span. When a quote is left unclosed, the regex backtracks one
/// whitespace character and matches an empty bare value there.
fn value_indicator(b: &[u8], p: usize) -> Option<(usize, usize)> {
    let n = b.len();
    let mut q = p;
    while q < n && is_html_ws(b[q]) {
        q += 1;
    }
    if q >= n || b[q] != b'=' {
        return None;
    }
    let r = q + 1;
    let mut s = r;
    while s < n && is_html_ws(b[s]) {
        s += 1;
    }
    if let Some(end) = value_at(b, s) {
        return Some((s, end));
    }
    if s > r {
        return Some((s - 1, s - 1));
    }
    None
}

#[inline]
fn lookbehind_ok(b: &[u8], p: usize) -> bool {
    p > 0 && matches!(b[p - 1], b'\'' | b'"' | b'\t' | b'\n' | b'\r' | 0x0c | b' ' | b'/')
}

/// Attribute name `(?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*` at `p`.
fn attr_name(b: &[u8], p: usize) -> Option<usize> {
    let n = b.len();
    if p >= n || !lookbehind_ok(b, p) {
        return None;
    }
    let c = b[p];
    if is_html_ws(c) || c == b'/' || c == b'>' {
        return None;
    }
    let mut q = p + 1;
    while q < n && !is_html_ws(b[q]) && !matches!(b[q], b'/' | b'=' | b'>') {
        q += 1;
    }
    Some(q)
}

/// `locatetagend` matched at `start` (the first letter of the tag name).
fn locatetagend(b: &[u8], start: usize) -> usize {
    let n = b.len();
    let mut p = start + 1;
    while p < n && !is_html_ws(b[p]) && b[p] != b'/' && b[p] != b'>' {
        p += 1;
    }
    while p < n && (is_html_ws(b[p]) || b[p] == b'/') {
        p += 1;
    }
    while let Some(name_end) = attr_name(b, p) {
        p = name_end;
        if let Some((_, end)) = value_indicator(b, p) {
            p = end;
        }
        while p < n && (is_html_ws(b[p]) || b[p] == b'/') {
            p += 1;
        }
    }
    if p < n && b[p] == b'>' {
        p += 1;
    }
    p
}

struct AttrMatch {
    name_end: usize,
    value: Option<(usize, usize)>,
    end: usize,
}

/// `attrfind_tolerant.match(rawdata, k)`.
fn attrfind(b: &[u8], k: usize) -> Option<AttrMatch> {
    let n = b.len();
    let name_end = attr_name(b, k)?;
    let value = value_indicator(b, name_end);
    let mut p = value.map_or(name_end, |(_, end)| end);
    loop {
        if p < n && (is_html_ws(b[p]) || (b[p] == b'/' && b.get(p + 1) != Some(&b'>'))) {
            p += 1;
        } else {
            break;
        }
    }
    Some(AttrMatch { name_end, value, end: p })
}

/// The tokenizer state of one `HTMLParser` instance.
pub struct HtmlParser {
    rawdata: String,
    cdata_elem: Option<String>,
    escapable: bool,
    pending: Vec<String>,
    pending_len: usize,
    parse_threshold: usize,
}

impl Default for HtmlParser {
    fn default() -> Self {
        Self::new()
    }
}

impl HtmlParser {
    pub fn new() -> Self {
        HtmlParser {
            rawdata: String::new(),
            cdata_elem: None,
            escapable: true,
            pending: Vec::new(),
            pending_len: 0,
            parse_threshold: 1,
        }
    }

    /// `parser.feed(data)`.
    pub fn feed(&mut self, data: &str, h: &mut impl Handler) -> PyResult<()> {
        self.pending_len += text::char_len(data);
        if self.pending_len < self.parse_threshold {
            self.pending.push(data.to_owned());
            return Ok(());
        }
        if !self.pending.is_empty() {
            let joined = self.pending.concat();
            self.rawdata.push_str(&joined);
            self.pending.clear();
        }
        self.rawdata.push_str(data);
        self.pending_len = 0;
        let before = self.rawdata.len();
        self.goahead(false, h)?;
        self.parse_threshold = if self.rawdata.len() < before { 1 } else { text::char_len(&self.rawdata) };
        Ok(())
    }

    /// `parser.close()`: handle buffered data as if followed by end of input.
    pub fn close(&mut self, h: &mut impl Handler) -> PyResult<()> {
        if !self.pending.is_empty() {
            let joined = self.pending.concat();
            self.rawdata.push_str(&joined);
            self.pending.clear();
            self.pending_len = 0;
        }
        self.goahead(true, h)
    }

    fn goahead(&mut self, end: bool, h: &mut impl Handler) -> PyResult<()> {
        let raw = std::mem::take(&mut self.rawdata);
        match self.goahead_inner(&raw, end, h) {
            Ok(i) => {
                self.rawdata = raw[i..].to_owned();
                Ok(())
            }
            Err(e) => {
                self.rawdata = raw;
                Err(e)
            }
        }
    }

    fn set_cdata_mode(&mut self, elem: &str, escapable: bool) {
        self.cdata_elem = Some(elem.to_lowercase());
        self.escapable = escapable;
    }

    fn clear_cdata_mode(&mut self) {
        self.cdata_elem = None;
        self.escapable = true;
    }

    /// `self.interesting.search(rawdata, i)` in CDATA/RCDATA mode.
    fn interesting_search(&self, raw: &str, i: usize) -> Option<usize> {
        let elem = self.cdata_elem.as_deref()?;
        if elem == "plaintext" {
            return Some(raw.len());
        }
        let b = raw.as_bytes();
        let e = elem.as_bytes();
        let mut p = i;
        while let Some(off) = raw[p..].find("</") {
            let s = p + off;
            let name_end = s + 2 + e.len();
            if name_end < b.len()
                && b[s + 2..name_end].eq_ignore_ascii_case(e)
                && matches!(b[name_end], b'\t' | b'\n' | b'\r' | 0x0c | b' ' | b'/' | b'>')
            {
                return Some(s);
            }
            p = s + 1;
        }
        None
    }

    fn goahead_inner(&mut self, raw: &str, end: bool, h: &mut impl Handler) -> PyResult<usize> {
        let b = raw.as_bytes();
        let n = b.len();
        let mut i = 0;
        while i < n {
            let j;
            if self.cdata_elem.is_none() {
                if let Some(off) = raw[i..].find('<') {
                    j = i + off;
                } else {
                    // A character reference may be cut in half at the end of the buffer.
                    let floor = raw.char_indices().rev().nth(33).map_or(0, |(k, _)| k).max(i);
                    if let Some(off) = raw[floor..].rfind('&') {
                        let amppos = floor + off;
                        if !b[amppos..].iter().any(|&c| matches!(c, b'\t' | b'\n' | b'\r' | 0x0c | b' ' | b';')) {
                            break;
                        }
                    }
                    j = n;
                }
            } else {
                match self.interesting_search(raw, i) {
                    Some(m) => j = m,
                    None => break,
                }
            }
            if i < j {
                let chunk = &raw[i..j];
                if self.escapable {
                    h.handle_data(&unescape(chunk)?)?;
                } else {
                    h.handle_data(chunk)?;
                }
            }
            i = j;
            if i == n {
                break;
            }
            let rest = &raw[i..];
            let k: Option<usize> = if starttagopen(b, i) {
                self.parse_starttag(raw, i, h)?
            } else if rest.starts_with("</") {
                self.parse_endtag(raw, i, h)?
            } else if rest.starts_with("<!--") {
                parse_comment(b, i)
            } else if rest.starts_with("<?") {
                find_byte(b, b'>', i + 2).map(|p| p + 1)
            } else if rest.starts_with("<!") {
                parse_html_declaration(b, i)
            } else if i + 1 < n || end {
                h.handle_data("<")?;
                Some(i + 1)
            } else {
                break;
            };
            let k = match k {
                Some(k) => k,
                None => {
                    if !end {
                        break;
                    }
                    // Incomplete construct at end of input: only a bare "</" becomes text.
                    if !starttagopen(b, i) && rest.starts_with("</") && i + 2 == n {
                        h.handle_data("</")?;
                    }
                    n
                }
            };
            i = k;
        }
        if end && i < n {
            let chunk = &raw[i..n];
            if self.escapable {
                h.handle_data(&unescape(chunk)?)?;
            } else {
                h.handle_data(chunk)?;
            }
            i = n;
        }
        Ok(i)
    }

    fn parse_starttag(&mut self, raw: &str, i: usize, h: &mut impl Handler) -> PyResult<Option<usize>> {
        let b = raw.as_bytes();
        let endpos = locatetagend(b, i + 1);
        if b[endpos - 1] != b'>' {
            return Ok(None);
        }
        let (name_end, mut k) = tagfind(b, i + 1);
        let tag = text::lower(&raw[i + 1..name_end]);
        let mut attrs: Attrs = Vec::new();
        while k < endpos {
            let Some(m) = attrfind(b, k) else { break };
            let name = text::lower(&raw[k..m.name_end]);
            let value = match m.value {
                None => None,
                Some((vs, ve)) => {
                    let mut v = &raw[vs..ve];
                    let quoted = |q: char| v.starts_with(q) && v.ends_with(q);
                    if quoted('\'') || quoted('"') {
                        v = if v.len() >= 2 { &v[1..v.len() - 1] } else { "" };
                    }
                    Some(if v.is_empty() { String::new() } else { unescape_attr(v)? })
                }
            };
            attrs.push((name, value));
            k = m.end;
        }
        let tail = if k < endpos { text::strip(&raw[k..endpos]) } else { "" };
        if tail != ">" && tail != "/>" {
            h.handle_data(&raw[i..endpos])?;
            return Ok(Some(endpos));
        }
        if tail.ends_with("/>") {
            h.handle_starttag(&tag, &attrs)?;
            h.handle_endtag(&tag)?;
        } else {
            h.handle_starttag(&tag, &attrs)?;
            if CDATA_CONTENT_ELEMENTS.contains(&tag.as_str()) || tag == "plaintext" {
                self.set_cdata_mode(&tag, false);
            } else if RCDATA_CONTENT_ELEMENTS.contains(&tag.as_str()) {
                self.set_cdata_mode(&tag, true);
            }
        }
        Ok(Some(endpos))
    }

    fn parse_endtag(&mut self, raw: &str, i: usize, h: &mut impl Handler) -> PyResult<Option<usize>> {
        let b = raw.as_bytes();
        if find_byte(b, b'>', i + 2).is_none() {
            return Ok(None);
        }
        if !endtagopen(b, i) {
            if b.get(i + 2) == Some(&b'>') {
                return Ok(Some(i + 3));
            }
            return Ok(find_byte(b, b'>', i + 2).map(|p| p + 1));
        }
        let j = locatetagend(b, i + 2);
        if b[j - 1] != b'>' {
            return Ok(None);
        }
        let (name_end, _) = tagfind(b, i + 2);
        let tag = text::lower(&raw[i + 2..name_end]);
        h.handle_endtag(&tag)?;
        self.clear_cdata_mode();
        Ok(Some(j))
    }
}

fn find_byte(b: &[u8], needle: u8, from: usize) -> Option<usize> {
    if from > b.len() {
        return None;
    }
    b[from..].iter().position(|&c| c == needle).map(|off| from + off)
}

fn find_bytes(b: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if from > b.len() {
        return None;
    }
    b[from..].windows(needle.len()).position(|w| w == needle).map(|off| from + off)
}

/// `parse_comment`: an empty comment closes abruptly at `>`/`->`; otherwise at `--!?>`.
fn parse_comment(b: &[u8], i: usize) -> Option<usize> {
    let s = i + 4;
    if b.get(s) == Some(&b'>') {
        return Some(s + 1);
    }
    if b.get(s) == Some(&b'-') && b.get(s + 1) == Some(&b'>') {
        return Some(s + 2);
    }
    let mut p = s;
    while let Some(q) = find_bytes(b, b"--", p) {
        if b.get(q + 2) == Some(&b'>') {
            return Some(q + 3);
        }
        if b.get(q + 2) == Some(&b'!') && b.get(q + 3) == Some(&b'>') {
            return Some(q + 4);
        }
        p = q + 1;
    }
    None
}

/// `parse_html_declaration` for everything but comments.
fn parse_html_declaration(b: &[u8], i: usize) -> Option<usize> {
    if b[i..].starts_with(b"<!--") {
        return parse_comment(b, i);
    }
    if b[i..].starts_with(b"<![CDATA[") {
        return find_bytes(b, b"]]>", i + 9).map(|j| j + 3);
    }
    if b.len() >= i + 9 && b[i..i + 9].eq_ignore_ascii_case(b"<!doctype") {
        return find_byte(b, b'>', i + 9).map(|p| p + 1);
    }
    find_byte(b, b'>', i + 2).map(|p| p + 1)
}

// ---------------------------------------------------------------------------
// html.unescape
// ---------------------------------------------------------------------------

fn lookup(name: &str) -> Option<&'static str> {
    HTML5.binary_search_by(|(k, _)| k.as_bytes().cmp(name.as_bytes())).ok().map(|i| HTML5[i].1)
}

/// `_invalid_charrefs`.
fn invalid_charref(num: u64) -> Option<&'static str> {
    Some(match num {
        0x00 => "\u{fffd}",
        0x0d => "\r",
        0x80 => "\u{20ac}",
        0x81 => "\u{81}",
        0x82 => "\u{201a}",
        0x83 => "\u{192}",
        0x84 => "\u{201e}",
        0x85 => "\u{2026}",
        0x86 => "\u{2020}",
        0x87 => "\u{2021}",
        0x88 => "\u{2c6}",
        0x89 => "\u{2030}",
        0x8a => "\u{160}",
        0x8b => "\u{2039}",
        0x8c => "\u{152}",
        0x8d => "\u{8d}",
        0x8e => "\u{17d}",
        0x8f => "\u{8f}",
        0x90 => "\u{90}",
        0x91 => "\u{2018}",
        0x92 => "\u{2019}",
        0x93 => "\u{201c}",
        0x94 => "\u{201d}",
        0x95 => "\u{2022}",
        0x96 => "\u{2013}",
        0x97 => "\u{2014}",
        0x98 => "\u{2dc}",
        0x99 => "\u{2122}",
        0x9a => "\u{161}",
        0x9b => "\u{203a}",
        0x9c => "\u{153}",
        0x9d => "\u{9d}",
        0x9e => "\u{17e}",
        0x9f => "\u{178}",
        _ => return None,
    })
}

/// `_invalid_codepoints`.
fn invalid_codepoint(num: u64) -> bool {
    matches!(num, 0x1..=0x8 | 0xb | 0xe..=0x1f | 0x7f..=0x9f | 0xfdd0..=0xfdef)
        || (num & 0xfffe == 0xfffe && num <= 0x10ffff)
}

/// Match `_charref` (`&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)`) at `amp`.
fn charref_at(s: &str, amp: usize) -> Option<usize> {
    let b = s.as_bytes();
    let n = b.len();
    let i = amp + 1;
    let semicolon = |k: usize| if k < n && b[k] == b';' { k + 1 } else { k };
    if i < n && b[i] == b'#' {
        let j = i + 1;
        if j < n && b[j].is_ascii_digit() {
            let mut k = j;
            while k < n && b[k].is_ascii_digit() {
                k += 1;
            }
            return Some(semicolon(k));
        }
        if j + 1 < n && (b[j] == b'x' || b[j] == b'X') && b[j + 1].is_ascii_hexdigit() {
            let mut k = j + 1;
            while k < n && b[k].is_ascii_hexdigit() {
                k += 1;
            }
            return Some(semicolon(k));
        }
        return None;
    }
    let mut count = 0;
    let mut k = i;
    for (off, c) in s[i..].char_indices() {
        if count == 32 || matches!(c, '\t' | '\n' | '\u{c}' | ' ' | '<' | '&' | '#' | ';') {
            break;
        }
        count += 1;
        k = i + off + c.len_utf8();
    }
    if count == 0 {
        return None;
    }
    Some(semicolon(k))
}

/// `_replace_charref` for the text after `&`.
fn replace_charref(s: &str, out: &mut String) -> PyResult<()> {
    if let Some(rest) = s.strip_prefix('#') {
        let num: Option<u64> = if let Some(hex) = rest.strip_prefix(['x', 'X']) {
            let digits = hex.trim_end_matches(';').trim_start_matches('0');
            if digits.len() > 15 {
                None
            } else {
                Some(u64::from_str_radix(if digits.is_empty() { "0" } else { digits }, 16).unwrap_or(u64::MAX))
            }
        } else {
            int_from_ascii_digits(rest.trim_end_matches(';'))?
        };
        let num = num.unwrap_or(u64::MAX);
        if let Some(rep) = invalid_charref(num) {
            out.push_str(rep);
        } else if (0xd800..=0xdfff).contains(&num) || num > 0x10ffff {
            out.push('\u{fffd}');
        } else if !invalid_codepoint(num) {
            out.push(char::from_u32(num as u32).unwrap_or('\u{fffd}'));
        }
        return Ok(());
    }
    if let Some(v) = lookup(s) {
        out.push_str(v);
        return Ok(());
    }
    let starts: Vec<usize> = s.char_indices().map(|(i, _)| i).collect();
    for x in (2..starts.len()).rev() {
        let cut = starts[x];
        if let Some(v) = lookup(&s[..cut]) {
            out.push_str(v);
            out.push_str(&s[cut..]);
            return Ok(());
        }
    }
    out.push('&');
    out.push_str(s);
    Ok(())
}

/// `html.unescape(s)`.
pub fn unescape(s: &str) -> PyResult<Cow<'_, str>> {
    if !s.contains('&') {
        return Ok(Cow::Borrowed(s));
    }
    let mut out = String::with_capacity(s.len());
    let mut last = 0;
    let mut p = 0;
    while let Some(off) = s[p..].find('&') {
        let amp = p + off;
        match charref_at(s, amp) {
            Some(end) => {
                out.push_str(&s[last..amp]);
                replace_charref(&s[amp + 1..end], &mut out)?;
                last = end;
                p = end;
            }
            None => p = amp + 1,
        }
    }
    out.push_str(&s[last..]);
    Ok(Cow::Owned(out))
}

/// `_unescape_attrvalue`: references in attribute values (HTML5 attribute rules).
fn unescape_attr(s: &str) -> PyResult<String> {
    let b = s.as_bytes();
    let n = b.len();
    let mut out = String::with_capacity(s.len());
    let mut last = 0;
    let mut p = 0;
    while let Some(off) = s[p..].find('&') {
        let amp = p + off;
        let i = amp + 1;
        let body_end = if i < n && b[i] == b'#' {
            let j = i + 1;
            if j < n && b[j].is_ascii_digit() {
                let mut k = j;
                while k < n && b[k].is_ascii_digit() {
                    k += 1;
                }
                Some(k)
            } else if j + 1 < n && (b[j] == b'x' || b[j] == b'X') && b[j + 1].is_ascii_hexdigit() {
                let mut k = j + 1;
                while k < n && b[k].is_ascii_hexdigit() {
                    k += 1;
                }
                Some(k)
            } else {
                None
            }
        } else if i < n && b[i].is_ascii_alphabetic() {
            let mut k = i + 1;
            while k < n && b[k].is_ascii_alphanumeric() {
                k += 1;
            }
            Some(k)
        } else {
            None
        };
        let Some(mut k) = body_end else {
            p = amp + 1;
            continue;
        };
        if k < n && (b[k] == b';' || b[k] == b'=') {
            k += 1;
        }
        let reference = &s[amp..k];
        out.push_str(&s[last..amp]);
        if reference.starts_with("&#") || (!reference.ends_with('=') && lookup(&reference[1..]).is_some()) {
            out.push_str(&unescape(reference)?);
        } else {
            out.push_str(reference);
        }
        last = k;
        p = k;
    }
    out.push_str(&s[last..]);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Recorder(Vec<String>);

    impl Handler for Recorder {
        fn handle_starttag(&mut self, tag: &str, attrs: &Attrs) -> PyResult<()> {
            self.0.push(format!("start {tag} {attrs:?}"));
            Ok(())
        }
        fn handle_endtag(&mut self, tag: &str) -> PyResult<()> {
            self.0.push(format!("end {tag}"));
            Ok(())
        }
        fn handle_data(&mut self, data: &str) -> PyResult<()> {
            self.0.push(format!("data {data:?}"));
            Ok(())
        }
    }

    fn events(html: &str, close: bool) -> Vec<String> {
        let mut parser = HtmlParser::new();
        let mut rec = Recorder::default();
        parser.feed(html, &mut rec).unwrap();
        if close {
            parser.close(&mut rec).unwrap();
        }
        rec.0
    }

    #[test]
    fn unescape_follows_html5_rules() {
        assert_eq!(
            unescape("&amp;&lt;x&gt; &notit; &#65;&#x42;&#0; &ampx &#; &").unwrap(),
            "&<x> ¬it; AB\u{fffd} &x &#; &"
        );
        assert_eq!(unescape("&#128;&#xD800;&#1114112;&#11;").unwrap(), "\u{20ac}\u{fffd}\u{fffd}");
    }

    #[test]
    fn chunking_matches_cpython() {
        assert_eq!(
            events("a < b<p class='x' id=y>t&amp;u</p>", false),
            vec![
                "data \"a \"",
                "data \"<\"",
                "data \" b\"",
                "start p [(\"class\", Some(\"x\")), (\"id\", Some(\"y\"))]",
                "data \"t&u\"",
                "end p"
            ]
        );
        assert_eq!(events("<script>if (a<b) x='</p>'</script>z", false)[1], "data \"if (a<b) x='</p>'\"");
        assert_eq!(events("tail &amp", false), Vec::<String>::new());
        assert_eq!(events("tail &amp", true), vec!["data \"tail &\""]);
        assert_eq!(events("x</", true), vec!["data \"x\"", "data \"</\""]);
        assert_eq!(events("<a b= 'c>d", true), vec!["start a [(\"b\", Some(\"\")), (\"'c\", None)]", "data \"d\""]);
        assert_eq!(events("<a b= 'c'>", false), vec!["start a [(\"b\", Some(\"c\"))]"]);
        assert_eq!(events("<a b= 'c >d", false), vec!["start a [(\"b\", Some(\"\")), (\"'c\", None)]", "data \"d\""]);
        assert_eq!(
            events("<br/><x a=\"1\"/>", false),
            vec!["start br []", "end br", "start x [(\"a\", Some(\"1\"))]", "end x"]
        );
        assert_eq!(events("<a x=1 =y>", false), vec!["start a [(\"x\", Some(\"1\")), (\"=y\", None)]"]);
    }
}
