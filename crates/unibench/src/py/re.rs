//! Python `re` semantics on top of the `regex` crate.
//!
//! Both engines report the same leftmost-first match for patterns without look-around or
//! back-references, so a Python pattern ports by rewriting its Unicode classes (`\d`, `\s`,
//! `\w`, `\b` follow CPython's `str` predicates, not Rust's) and by emulating the one
//! construct the crate lacks: a trailing look-ahead.

use regex::Regex;

use super::text::RE_SPACE;
use super::unicode_tables::WORD;

/// The body of a character class matching Python's `\w` (`str.isalnum()` or `_`).
pub fn word_class() -> String {
    WORD.iter().map(|&(start, end)| format!("\\x{{{start:X}}}-\\x{{{end:X}}}")).collect()
}

/// The body of a character class matching Python's `\s` (`str.isspace()`).
pub fn space_class() -> &'static str {
    RE_SPACE
}

/// The body of a character class matching Python's `\d` (Unicode decimal digits).
pub fn digit_class() -> String {
    super::re_digit_class()
}

/// The texts of one match's groups `1..=groups`; a group that did not participate is
/// `""`, as `re.findall` reports it.
fn group_texts(caps: &regex::Captures<'_>, groups: usize) -> Vec<String> {
    (1..=groups).map(|i| caps.get(i).map_or_else(String::new, |m| m.as_str().to_owned())).collect()
}

/// `re.findall(pattern, text)` for a pattern with capturing groups: one entry per
/// non-overlapping match holding every group's text.
pub fn findall(re: &Regex, text: &str) -> Vec<Vec<String>> {
    let groups = re.captures_len() - 1;
    re.captures_iter(text).map(|caps| group_texts(&caps, groups)).collect()
}

/// `re.findall` for a pattern of the form `(...)(?=tail)`, written for this crate as
/// `(...)tail` with `reported` leading groups: the tail is matched but not consumed, so
/// the next search resumes where the last reported group ends. Every reported match must
/// be non-empty, which holds for the anchored literal prefixes this is used with.
pub fn findall_lookahead(re: &Regex, text: &str, reported: usize) -> Vec<Vec<String>> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(caps) = re.captures_at(text, at) {
        let end = caps.get(reported).map_or_else(|| caps.get(0).map_or(at, |m| m.start()), |m| m.end());
        found.push(group_texts(&caps, reported));
        if end <= at {
            break;
        }
        at = end;
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classes_follow_python_definitions() {
        let word = Regex::new(&format!("^[{}]+$", word_class())).unwrap();
        // Letters and digits of any script and the underscore are word characters; a
        // combining mark is not (Rust's `\w` would accept it).
        assert!(word.is_match("abc_\u{e9}\u{4e00}\u{661}"));
        assert!(!word.is_match("\u{301}"));
        assert!(!word.is_match("-"));
        let space = Regex::new(&format!("^[{}]+$", space_class())).unwrap();
        assert!(space.is_match(" \t\u{1c}\u{a0}\u{3000}"));
        assert!(!space.is_match("\u{200b}"));
        let digit = Regex::new(&format!("^[{}]+$", digit_class())).unwrap();
        assert!(digit.is_match("09\u{661}\u{ff19}"));
        assert!(!digit.is_match("\u{b2}"));
    }

    #[test]
    fn findall_reports_empty_text_for_absent_groups() {
        let re = Regex::new(r"a(b)?(c)").unwrap();
        assert_eq!(
            findall(&re, "acabc"),
            vec![vec!["".to_owned(), "c".to_owned()], vec!["b".to_owned(), "c".to_owned()]]
        );
    }

    #[test]
    fn lookahead_does_not_consume_its_tail() {
        // Python: re.findall(r'(x.*?)(?=y)', 'x1yx2yy') == ['x1', 'x2']
        let re = Regex::new(r"(x.*?)y").unwrap();
        let found = findall_lookahead(&re, "x1yx2yy", 1);
        assert_eq!(found, vec![vec!["x1".to_owned()], vec!["x2".to_owned()]]);
        // Python: re.findall(r'(a.)(?=a)', 'aaaa') == ['aa'] and, with one more 'a' for the
        // second look-ahead to see, re.findall(r'(a.)(?=a)', 'aaaaa') == ['aa', 'aa'].
        let re = Regex::new(r"(a.)a").unwrap();
        assert_eq!(findall_lookahead(&re, "aaaa", 1), vec![vec!["aa".to_owned()]]);
        let re = Regex::new(r"(a.)a").unwrap();
        assert_eq!(findall_lookahead(&re, "aaaaa", 1), vec![vec!["aa".to_owned()], vec!["aa".to_owned()]]);
    }
}
