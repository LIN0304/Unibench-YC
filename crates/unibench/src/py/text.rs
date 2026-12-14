//! Python `str` semantics that differ from Rust's: whitespace (`\x1c`–`\x1f` count as
//! whitespace in Python), `split()`, `splitlines()`, `casefold()`, `repr()` and
//! code-point slicing.

use super::unicode_tables::{CASEFOLD, PRINTABLE};
use std::fmt::Write as _;

/// `str.isspace()` for one character (CPython 3.13 / Unicode 15.1).
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\t'..='\r'
            | '\u{1c}'..='\u{1f}'
            | ' '
            | '\u{85}'
            | '\u{a0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200a}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202f}'
            | '\u{205f}'
            | '\u{3000}'
    )
}

/// The character class of Python's `\s` in a `str` pattern, for use inside `regex` classes.
pub const RE_SPACE: &str =
    r"\t\n\x0B\x0C\r\x1C-\x1F \x{85}\x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}";

/// `s.strip()`.
pub fn strip(s: &str) -> &str {
    s.trim_matches(is_space)
}

/// `s.lstrip()`.
pub fn lstrip(s: &str) -> &str {
    s.trim_start_matches(is_space)
}

/// `s.rstrip()`.
pub fn rstrip(s: &str) -> &str {
    s.trim_end_matches(is_space)
}

/// `s.strip(chars)`.
pub fn strip_chars<'a>(s: &'a str, chars: &str) -> &'a str {
    s.trim_matches(|c| chars.contains(c))
}

/// `s.split()` with no separator: runs of whitespace separate fields, empty fields vanish.
pub fn split_ws(s: &str) -> Vec<&str> {
    s.split(is_space).filter(|part| !part.is_empty()).collect()
}

/// `s.split(None, maxsplit)`: at most `maxsplit` splits; the remainder keeps its trailing
/// whitespace but not its leading whitespace.
pub fn split_ws_max(s: &str, maxsplit: usize) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut rest = s;
    for _ in 0..maxsplit {
        rest = lstrip(rest);
        if rest.is_empty() {
            return parts;
        }
        let end = rest.find(is_space).unwrap_or(rest.len());
        parts.push(&rest[..end]);
        rest = &rest[end..];
    }
    let remainder = lstrip(rest);
    if !remainder.is_empty() {
        parts.push(remainder);
    }
    parts
}

/// `" ".join(s.split())`: collapse every whitespace run to one space and trim the ends.
pub fn collapse_ws(s: &str) -> String {
    split_ws(s).join(" ")
}

/// `s.splitlines()` (line boundaries are not kept).
pub fn splitlines(s: &str) -> Vec<&str> {
    let mut lines = Vec::new();
    let mut start = 0;
    let mut iter = s.char_indices().peekable();
    while let Some((i, c)) = iter.next() {
        let boundary = matches!(
            c,
            '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{1c}' | '\u{1d}' | '\u{1e}' | '\u{85}' | '\u{2028}' | '\u{2029}'
        );
        if !boundary {
            continue;
        }
        lines.push(&s[start..i]);
        let mut next = i + c.len_utf8();
        if c == '\r' {
            if let Some(&(j, '\n')) = iter.peek() {
                iter.next();
                next = j + 1;
            }
        }
        start = next;
    }
    if start < s.len() {
        lines.push(&s[start..]);
    }
    lines
}

/// `s.casefold()`.
pub fn casefold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match CASEFOLD.binary_search_by_key(&(c as u32), |&(k, _)| k) {
            Ok(i) => out.push_str(CASEFOLD[i].1),
            Err(_) => out.push(c),
        }
    }
    out
}

/// `s.lower()`. Rust's full lowercase mapping (with the Final_Sigma rule) agrees with
/// CPython's for every character both Unicode versions assign.
pub fn lower(s: &str) -> String {
    s.to_lowercase()
}

/// `s.title()` for text whose cased characters are ASCII or have one-character mappings.
pub fn title(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut previous_cased = false;
    for c in s.chars() {
        let cased = c.is_lowercase() || c.is_uppercase();
        if previous_cased {
            out.extend(c.to_lowercase());
        } else {
            out.extend(c.to_uppercase());
        }
        previous_cased = cased;
    }
    out
}

/// `str.isprintable()` for one character.
pub fn is_printable(c: char) -> bool {
    let cp = c as u32;
    PRINTABLE
        .binary_search_by(|&(lo, hi)| {
            if hi < cp {
                std::cmp::Ordering::Less
            } else if lo > cp {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

/// `repr(s)` for a `str`.
pub fn repr_str(s: &str) -> String {
    let quote = if s.contains('\'') && !s.contains('"') { '"' } else { '\'' };
    let mut out = String::with_capacity(s.len() + 2);
    out.push(quote);
    for c in s.chars() {
        match c {
            c if c == quote || c == '\\' => {
                out.push('\\');
                out.push(c);
            }
            '\t' => out.push_str("\\t"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            c if (c as u32) < 0x20 || c as u32 == 0x7f => {
                let _ = write!(out, "\\x{:02x}", c as u32);
            }
            c if (c as u32) < 0x7f => out.push(c),
            c if is_printable(c) => out.push(c),
            c => {
                let cp = c as u32;
                if cp <= 0xff {
                    let _ = write!(out, "\\x{cp:02x}");
                } else if cp <= 0xffff {
                    let _ = write!(out, "\\u{cp:04x}");
                } else {
                    let _ = write!(out, "\\U{cp:08x}");
                }
            }
        }
    }
    out.push(quote);
    out
}

/// `repr(list_of_str)`, e.g. `['a', 'b']`.
pub fn repr_str_list<S: AsRef<str>>(items: &[S]) -> String {
    let parts: Vec<String> = items.iter().map(|s| repr_str(s.as_ref())).collect();
    format!("[{}]", parts.join(", "))
}

/// `len(s)`: the number of code points.
pub fn char_len(s: &str) -> usize {
    s.chars().count()
}

/// `s[:n]` with `n` counted in code points.
pub fn prefix_chars(s: &str, n: usize) -> &str {
    match s.char_indices().nth(n) {
        Some((i, _)) => &s[..i],
        None => s,
    }
}

/// `s[n:]` with `n` counted in code points.
pub fn suffix_from_chars(s: &str, n: usize) -> &str {
    match s.char_indices().nth(n) {
        Some((i, _)) => &s[i..],
        None => "",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::py::unicode_tables::WHITESPACE;

    #[test]
    fn whitespace_matches_cpython_table() {
        for cp in 0..=0x10ffffu32 {
            if let Some(c) = char::from_u32(cp) {
                assert_eq!(is_space(c), WHITESPACE.contains(&cp), "U+{cp:04X}");
            }
        }
        let re = regex::Regex::new(&format!("^[{RE_SPACE}]$")).unwrap();
        for cp in 0..=0x10ffffu32 {
            if let Some(c) = char::from_u32(cp) {
                assert_eq!(re.is_match(c.encode_utf8(&mut [0; 4])), WHITESPACE.contains(&cp), "U+{cp:04X}");
            }
        }
    }

    #[test]
    fn split_and_strip_follow_python() {
        assert_eq!(split_ws("\u{1f} a\u{a0}b \n"), vec!["a", "b"]);
        assert_eq!(split_ws_max("HTTP/1.1 200 OK\r\n", 2), vec!["HTTP/1.1", "200", "OK\r\n"]);
        assert_eq!(split_ws_max("HTTP/1.1 200\r\n", 2), vec!["HTTP/1.1", "200"]);
        assert_eq!(split_ws_max(" a  b c ", 1), vec!["a", "b c "]);
        assert!(split_ws_max("  ", 2).is_empty());
        assert_eq!(strip("\u{1c}x\u{3000}"), "x");
        assert_eq!(splitlines("a\r\nb\rc\u{2028}d\n"), vec!["a", "b", "c", "d"]);
        assert_eq!(splitlines("a\n\nb"), vec!["a", "", "b"]);
        assert!(splitlines("").is_empty());
    }

    #[test]
    fn repr_and_casefold_follow_python() {
        assert_eq!(repr_str("it's"), "\"it's\"");
        assert_eq!(repr_str("a'b\"c"), "'a\\'b\"c'");
        assert_eq!(repr_str("tab\there\u{7f}\u{a0}é\u{200b}\u{10ffff}"), "'tab\\there\\x7f\\xa0é\\u200b\\U0010ffff'");
        assert_eq!(repr_str_list(&["candidates"]), "['candidates']");
        assert_eq!(repr_str_list::<&str>(&[]), "[]");
        assert_eq!(casefold("Straße ﬁ"), "strasse fi");
        assert_eq!(title("batch"), "Batch");
        assert_eq!(prefix_chars("héllo", 2), "hé");
    }
}
