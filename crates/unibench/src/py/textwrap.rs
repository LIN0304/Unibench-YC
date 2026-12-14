//! `textwrap.wrap` and `textwrap.fill` with their default options, as `argparse` uses them:
//! long words are broken, preferably after a hyphen; hyphenated words may break at their
//! hyphens; whitespace is dropped at line edges.

use super::{decimal_value, text::is_space};

/// `textwrap._whitespace`: the characters `TextWrapper` treats as word separators.
fn is_separator(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\x0b' | '\x0c' | '\r' | ' ')
}

/// `\w` for `str` patterns.
fn is_word(c: char) -> bool {
    c == '_' || c.is_alphanumeric()
}

/// `[^\d\W]`: a word character that is not a decimal digit.
fn is_letter(c: char) -> bool {
    is_word(c) && decimal_value(c).is_none()
}

/// `[\w!"'&.,?]`: characters an em-dash may follow.
fn is_word_punct(c: char) -> bool {
    is_word(c) || matches!(c, '!' | '"' | '\'' | '&' | '.' | ',' | '?')
}

/// `(?=-{2,}\w)` at `at`.
fn em_dash_at(t: &[char], at: usize) -> bool {
    let end = at + t[at..].iter().take_while(|&&c| c == '-').count();
    end - at >= 2 && t.get(end).is_some_and(|&c| is_word(c))
}

/// A word chunk ends here with a hyphen: `-(?:(?<=lt{2}-)|(?<=lt-lt-))(?=lt-?lt)`, the
/// hyphen being `t[at]`.
fn hyphen_break_at(t: &[char], at: usize) -> bool {
    let letter = |i: usize| t.get(i).is_some_and(|&c| is_letter(c));
    if t.get(at) != Some(&'-') {
        return false;
    }
    let behind = (at >= 2 && letter(at - 2) && letter(at - 1))
        || (at >= 3 && letter(at - 3) && t[at - 2] == '-' && letter(at - 1));
    let ahead = letter(at + 1) && (letter(at + 2) || (t.get(at + 2) == Some(&'-') && letter(at + 3)));
    behind && ahead
}

/// `TextWrapper.wordsep_re.split(text)` without its empty strings: runs of whitespace,
/// em-dashes between words, and words split after their inner hyphens.
fn chunks(t: &[char]) -> Vec<Vec<char>> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < t.len() {
        let start = i;
        if is_separator(t[i]) {
            i += t[i..].iter().take_while(|&&c| is_separator(c)).count();
        } else if i > 0 && is_word_punct(t[i - 1]) && em_dash_at(t, i) {
            i += t[i..].iter().take_while(|&&c| c == '-').count();
        } else {
            // A lazy run of non-whitespace, ended by the first terminator that applies.
            let mut end = i + 1;
            loop {
                if hyphen_break_at(t, end) {
                    end += 1;
                    break;
                }
                if end == t.len() || is_separator(t[end]) || (is_word_punct(t[end - 1]) && em_dash_at(t, end)) {
                    break;
                }
                end += 1;
            }
            i = end;
        }
        out.push(t[start..i].to_vec());
    }
    out
}

/// `str.expandtabs(tabsize)`.
fn expand_tabs(s: &str, tabsize: usize) -> String {
    let mut out = String::with_capacity(s.len());
    let mut column = 0;
    for c in s.chars() {
        match c {
            '\t' => {
                let n = tabsize - column % tabsize;
                out.extend(std::iter::repeat_n(' ', n));
                column += n;
            }
            '\n' | '\r' => {
                out.push(c);
                column = 0;
            }
            _ => {
                out.push(c);
                column += 1;
            }
        }
    }
    out
}

/// `chunk.strip() == ''`.
fn blank(chunk: &[char]) -> bool {
    chunk.iter().all(|&c| is_space(c))
}

/// `TextWrapper._handle_long_word`: put as much of an over-long chunk on the line as fits,
/// breaking after its last hyphen when there is one.
fn handle_long_word(chunks: &mut Vec<Vec<char>>, line: &mut Vec<Vec<char>>, used: usize, width: usize) {
    let space_left = if width < 1 { 1 } else { width - used };
    if space_left > 0 {
        let Some(chunk) = chunks.pop() else { return };
        let mut end = space_left.min(chunk.len());
        if chunk.len() > space_left
            && let Some(hyphen) = chunk[..space_left].iter().rposition(|&c| c == '-')
            && hyphen > 0
            && chunk[..hyphen].iter().any(|&c| c != '-')
        {
            end = hyphen + 1;
        }
        line.push(chunk[..end].to_vec());
        chunks.push(chunk[end..].to_vec());
    } else if line.is_empty() {
        line.extend(chunks.pop());
    }
}

/// `textwrap.wrap(text, width)` for `width >= 1`.
pub fn wrap(text: &str, width: usize) -> Vec<String> {
    let text: Vec<char> = expand_tabs(text, 8).chars().map(|c| if is_separator(c) { ' ' } else { c }).collect();
    let mut chunks = chunks(&text);
    chunks.reverse();
    let mut lines = Vec::new();
    while !chunks.is_empty() {
        let mut line: Vec<Vec<char>> = Vec::new();
        let mut used = 0;
        if !lines.is_empty() && chunks.last().is_some_and(|c| blank(c)) {
            chunks.pop();
        }
        while let Some(chunk) = chunks.last() {
            if used + chunk.len() > width {
                break;
            }
            used += chunk.len();
            line.extend(chunks.pop());
        }
        if chunks.last().is_some_and(|c| c.len() > width) {
            handle_long_word(&mut chunks, &mut line, used, width);
        }
        if line.last().is_some_and(|c| blank(c)) {
            line.pop();
        }
        if !line.is_empty() {
            lines.push(line.concat().into_iter().collect());
        }
    }
    lines
}

/// `textwrap.fill(text, width)`.
pub fn fill(text: &str, width: usize) -> String {
    wrap(text, width).join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(text: &str) -> Vec<String> {
        chunks(&text.chars().collect::<Vec<_>>()).into_iter().map(|c| c.into_iter().collect()).collect()
    }

    #[test]
    fn chunks_follow_the_documented_example() {
        assert_eq!(
            split("Look, goof-ball -- use the -b option!"),
            ["Look,", " ", "goof-", "ball", " ", "--", " ", "use", " ", "the", " ", "-b", " ", "option!"]
        );
        assert_eq!(
            split("byte-for-byte a-b-cd x--y"),
            ["byte-", "for-", "byte", " ", "a-b-", "cd", " ", "x", "--", "y"]
        );
    }

    #[test]
    fn wraps_like_python() {
        assert_eq!(
            wrap("The reference is a byte-for-byte baseline.", 25),
            ["The reference is a byte-", "for-byte baseline."]
        );
        assert_eq!(wrap("aaaaaaaaaaaaaaa", 4), ["aaaa", "aaaa", "aaaa", "aaa"]);
        assert_eq!(wrap("x abcdefgh-ijklmnop", 9), ["x", "abcdefgh-", "ijklmnop"]);
        assert_eq!(wrap("", 10), Vec::<String>::new());
    }
}
