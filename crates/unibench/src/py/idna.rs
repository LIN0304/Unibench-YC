//! CPython's `idna` codec (`str.encode("idna")`): RFC 3490 ToASCII with RFC 3491 nameprep,
//! as `encodings.idna` implements it, for the hostnames the source registry normalizes.
//!
//! Nameprep runs on Unicode 3.2 (`unicodedata.ucd_3_2_0`). The stringprep tables in
//! `idna_tables` are captured from CPython 3.13. NFKC reuses `unicode-normalization` under
//! the restrictions CPython applies to its own database for `ucd_3_2_0`: characters
//! unassigned in Unicode 3.2 do not decompose, five decompositions keep their Unicode 3.2
//! values, and combining classes and compositions exist only for characters assigned in
//! CPython's Unicode 15.1.

use std::cmp::Ordering;

use unicode_normalization::char as ucd;

use super::idna_tables::{ASSIGNED_3_2, ASSIGNED_CURRENT, B1, B2, CORRECTIONS_3_2, D1, D2, PROHIBITED};
use super::{Exc, PyErr, PyResult, text};

/// IDNA section 3.1: the full stop and its ideographic and fullwidth forms separate labels.
const DOTS: [char; 4] = ['.', '\u{3002}', '\u{FF0E}', '\u{FF61}'];

/// A `UnicodeEncodeError` before formatting: code point positions and the reason.
struct EncodeError {
    start: usize,
    end: usize,
    reason: String,
}

fn fail<T>(start: usize, end: usize, reason: impl Into<String>) -> Result<T, EncodeError> {
    Err(EncodeError { start, end, reason: reason.into() })
}

/// `input.encode("idna").decode("ascii")`, raising `UnicodeEncodeError` with CPython's text.
pub fn encode(input: &str) -> PyResult<String> {
    let chars: Vec<char> = input.chars().collect();
    encode_chars(&chars).map_err(|error| PyErr::new(Exc::UnicodeEncodeError, error_text(&chars, &error)))
}

/// `str(UnicodeEncodeError("idna", object, start, end, reason))`. CPython names the
/// character at `start` of the whole input even when nameprep computed the position on a
/// label of a different length.
fn error_text(object: &[char], error: &EncodeError) -> String {
    if error.start < object.len() && error.end == error.start + 1 {
        let code = u32::from(object[error.start]);
        let escaped = if code <= 0xFF {
            format!("\\x{code:02x}")
        } else if code <= 0xFFFF {
            format!("\\u{code:04x}")
        } else {
            format!("\\U{code:08x}")
        };
        format!("'idna' codec can't encode character '{escaped}' in position {}: {}", error.start, error.reason)
    } else {
        format!("'idna' codec can't encode characters in position {}-{}: {}", error.start, error.end - 1, error.reason)
    }
}

/// `Codec.encode`: an ASCII name only has its label lengths checked; any other name is
/// split on the four dots and each label converted with ToASCII.
fn encode_chars(input: &[char]) -> Result<String, EncodeError> {
    if input.is_empty() {
        return Ok(String::new());
    }
    if input.iter().all(char::is_ascii) {
        let labels: Vec<&[char]> = input.split(|&c| c == '.').collect();
        let mut offset = 0;
        for label in &labels[..labels.len() - 1] {
            if label.is_empty() {
                return fail(offset, offset + 1, "label empty");
            }
            offset += label.len() + 1;
        }
        let mut offset = 0;
        for label in &labels {
            if label.len() >= 64 {
                return fail(offset, offset + label.len(), "label too long");
            }
            offset += label.len() + 1;
        }
        return Ok(input.iter().collect());
    }
    let mut labels: Vec<&[char]> = input.split(|c| DOTS.contains(c)).collect();
    let trailing_dot = labels.last().is_some_and(|label| label.is_empty());
    if trailing_dot {
        labels.pop();
    }
    let mut result = String::new();
    let mut offset = 0;
    for label in labels {
        if !result.is_empty() {
            result.push('.');
        }
        let ascii = to_ascii(label).map_err(|error| EncodeError {
            start: offset + error.start,
            end: offset + error.end,
            reason: error.reason,
        })?;
        result.push_str(&ascii);
        offset += label.len() + 1;
    }
    if trailing_dot {
        result.push('.');
    }
    Ok(result)
}

/// The 1..63 length rule ToASCII applies to an ASCII label.
fn checked_ascii(label: &[char]) -> Result<String, EncodeError> {
    if !label.is_empty() && label.len() < 64 {
        Ok(label.iter().collect())
    } else if label.is_empty() {
        fail(0, 1, "label empty")
    } else {
        fail(0, label.len(), "label too long")
    }
}

/// RFC 3490 ToASCII with AllowUnassigned and without UseSTD3ASCIIRules.
fn to_ascii(label: &[char]) -> Result<String, EncodeError> {
    if label.iter().all(char::is_ascii) {
        return checked_ascii(label);
    }
    let label = nameprep(label)?;
    if label.iter().all(char::is_ascii) {
        return checked_ascii(&label);
    }
    if text::lower(&label.iter().collect::<String>()).starts_with("xn--") {
        return fail(0, 4, "Label starts with ACE prefix");
    }
    let encoded = format!("xn--{}", punycode(&label));
    if encoded.len() < 64 { Ok(encoded) } else { fail(0, label.len(), "label too long") }
}

fn in_table(table: &[(u32, u32)], c: char) -> bool {
    let code = u32::from(c);
    table
        .binary_search_by(|&(low, high)| {
            if high < code {
                Ordering::Less
            } else if low > code {
                Ordering::Greater
            } else {
                Ordering::Equal
            }
        })
        .is_ok()
}

/// RFC 3491 nameprep: map (B.1, B.2), NFKC, prohibit, then the bidi rules. Error positions
/// refer to the normalized label.
fn nameprep(label: &[char]) -> Result<Vec<char>, EncodeError> {
    let mut mapped = Vec::with_capacity(label.len());
    for &c in label {
        if in_table(B1, c) {
            continue;
        }
        match B2.binary_search_by_key(&u32::from(c), |&(code, _)| code) {
            Ok(index) => mapped.extend(B2[index].1.chars()),
            Err(_) => mapped.push(c),
        }
    }
    let label = nfkc_3_2(&mapped);
    for (index, &c) in label.iter().enumerate() {
        if in_table(PROHIBITED, c) {
            return fail(index, index + 1, format!("Invalid character {}", text::repr_str(&c.to_string())));
        }
    }
    let rand_al: Vec<bool> = label.iter().map(|&c| in_table(D1, c)).collect();
    if rand_al.contains(&true) {
        if let Some(index) = label.iter().position(|&c| in_table(D2, c)) {
            return fail(index, index + 1, "Violation of BIDI requirement 2");
        }
        if !rand_al[0] {
            return fail(0, 1, "Violation of BIDI requirement 3");
        }
        if !rand_al[rand_al.len() - 1] {
            return fail(label.len() - 1, label.len(), "Violation of BIDI requirement 3");
        }
    }
    Ok(label)
}

/// `ucd_3_2_0.normalize("NFKC", ...)` as CPython computes it.
fn nfkc_3_2(chars: &[char]) -> Vec<char> {
    let mut decomposed = Vec::with_capacity(chars.len());
    for &c in chars {
        decompose_3_2(c, &mut decomposed);
    }
    canonical_order(&mut decomposed);
    compose(&decomposed)
}

/// Full compatibility decomposition. Hangul syllables decompose before CPython's version
/// check; a character unassigned in Unicode 3.2 stays as it is.
fn decompose_3_2(c: char, out: &mut Vec<char>) {
    let code = u32::from(c);
    if (0xAC00..0xAC00 + 11172).contains(&code) {
        ucd::decompose_compatible(c, |part| out.push(part));
    } else if !in_table(ASSIGNED_3_2, c) {
        out.push(c);
    } else if let Ok(index) = CORRECTIONS_3_2.binary_search_by_key(&code, |&(from, _)| from) {
        let old = char::from_u32(CORRECTIONS_3_2[index].1).expect("generated table holds scalar values");
        decompose_3_2(old, out);
    } else {
        ucd::decompose_compatible(c, |part| out.push(part));
    }
}

/// The canonical combining class from CPython's current database: zero for a character it
/// does not have.
fn combining_class(c: char) -> u8 {
    if in_table(ASSIGNED_CURRENT, c) { ucd::canonical_combining_class(c) } else { 0 }
}

/// CPython's canonical ordering: an insertion sort of each run of non-starters.
fn canonical_order(chars: &mut [char]) {
    if chars.is_empty() {
        return;
    }
    let mut prev = combining_class(chars[0]);
    for i in 1..chars.len() {
        let cur = combining_class(chars[i]);
        if prev == 0 || cur == 0 || prev <= cur {
            prev = cur;
            continue;
        }
        let mut o = i - 1;
        loop {
            chars.swap(o, o + 1);
            if o == 0 {
                break;
            }
            o -= 1;
            let before = combining_class(chars[o]);
            if before == 0 || before <= cur {
                break;
            }
        }
        prev = combining_class(chars[i]);
    }
}

/// A primary composite of CPython's current database, if `first` and `second` form one.
fn primary_composite(first: char, second: char) -> Option<char> {
    ucd::compose(first, second).filter(|&composite| in_table(ASSIGNED_CURRENT, composite))
}

const L_BASE: u32 = 0x1100;
const V_BASE: u32 = 0x1161;
const T_BASE: u32 = 0x11A7;
const S_BASE: u32 = 0xAC00;
const L_COUNT: u32 = 19;
const V_COUNT: u32 = 21;
const T_COUNT: u32 = 28;

/// CPython's canonical composition over decomposed, canonically ordered text: Hangul
/// L V (T) runs first, then each starter absorbs the unblocked characters it composes with.
fn compose(chars: &[char]) -> Vec<char> {
    let len = chars.len();
    let mut out = Vec::with_capacity(len);
    let mut skipped = vec![false; len];
    let mut i = 0;
    while i < len {
        if skipped[i] {
            i += 1;
            continue;
        }
        let code = u32::from(chars[i]);
        if (L_BASE..L_BASE + L_COUNT).contains(&code)
            && i + 1 < len
            && (V_BASE..V_BASE + V_COUNT).contains(&u32::from(chars[i + 1]))
        {
            let mut syllable = S_BASE + ((code - L_BASE) * V_COUNT + (u32::from(chars[i + 1]) - V_BASE)) * T_COUNT;
            i += 2;
            if i < len && T_BASE < u32::from(chars[i]) && u32::from(chars[i]) < T_BASE + T_COUNT {
                syllable += u32::from(chars[i]) - T_BASE;
                i += 1;
            }
            out.push(char::from_u32(syllable).expect("Hangul syllables are scalar values"));
            continue;
        }
        let mut base = chars[i];
        // Only starters begin a composition pair.
        if combining_class(base) == 0 {
            let mut blocking = 0;
            let mut next = i + 1;
            while next < len {
                let class = combining_class(chars[next]);
                if blocking != 0 {
                    if class == 0 {
                        break;
                    }
                    if blocking >= class {
                        next += 1;
                        continue;
                    }
                }
                if let Some(composite) = primary_composite(base, chars[next]) {
                    base = composite;
                    skipped[next] = true;
                } else if class == 0 {
                    break;
                } else {
                    blocking = class;
                }
                next += 1;
            }
        }
        out.push(base);
        i += 1;
    }
    out
}

/// `str.encode("punycode")` (RFC 3492) as `encodings.punycode` computes it.
fn punycode(text: &[char]) -> String {
    let base: String = text.iter().filter(|c| c.is_ascii()).collect();
    let mut extended: Vec<char> = text.iter().copied().filter(|c| !c.is_ascii()).collect();
    extended.sort_unstable();
    extended.dedup();
    let deltas = insertion_unsort(text, &extended);
    let encoded = generate_integers(base.len(), &deltas);
    if base.is_empty() { encoded } else { format!("{base}-{encoded}") }
}

fn insertion_unsort(text: &[char], extended: &[char]) -> Vec<i64> {
    let mut result = Vec::new();
    let mut old_char: i64 = 0x80;
    let mut old_index: i64 = -1;
    for &c in extended {
        let code = i64::from(u32::from(c));
        let shorter = text.iter().filter(|&&other| other < c).count() as i64;
        let mut delta = (shorter + 1) * (code - old_char);
        let (mut index, mut pos): (i64, i64) = (-1, -1);
        while let Some((found_index, found_pos)) = selective_find(text, c, index, pos) {
            index = found_index;
            pos = found_pos;
            delta += index - old_index;
            result.push(delta - 1);
            old_index = index;
            delta = 0;
        }
        old_char = code;
    }
    result
}

/// The next occurrence of `c` after `pos`, with its index among the characters up to `c`.
fn selective_find(text: &[char], c: char, mut index: i64, mut pos: i64) -> Option<(i64, i64)> {
    loop {
        pos += 1;
        let other = *text.get(usize::try_from(pos).ok()?)?;
        if other == c {
            return Some((index + 1, pos));
        }
        if other < c {
            index += 1;
        }
    }
}

fn generate_integers(base_len: usize, deltas: &[i64]) -> String {
    let mut result = String::new();
    let mut bias = 72;
    for (points, &delta) in deltas.iter().enumerate() {
        generate_generalized_integer(delta, bias, &mut result);
        bias = adapt(delta, points == 0, (base_len + points + 1) as i64);
    }
    result
}

fn generate_generalized_integer(mut n: i64, bias: i64, out: &mut String) {
    const DIGITS: &[u8; 36] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    let mut j = 0;
    loop {
        let t = (36 * (j + 1) - bias).clamp(1, 26);
        if n < t {
            out.push(char::from(DIGITS[n as usize]));
            return;
        }
        out.push(char::from(DIGITS[(t + (n - t) % (36 - t)) as usize]));
        n = (n - t) / (36 - t);
        j += 1;
    }
}

fn adapt(mut delta: i64, first: bool, num_chars: i64) -> i64 {
    delta /= if first { 700 } else { 2 };
    delta += delta / num_chars;
    let mut divisions = 0;
    while delta > 455 {
        delta /= 35;
        divisions += 36;
    }
    divisions + 36 * delta / (delta + 38)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn err(input: &str) -> String {
        encode(input).unwrap_err().msg
    }

    #[test]
    fn encodes_hostnames_like_python() {
        // Expected values from CPython 3.13.18 `str.encode("idna")`.
        assert_eq!(encode("").unwrap(), "");
        assert_eq!(encode("Example.COM.").unwrap(), "Example.COM.");
        assert_eq!(encode("b\u{FC}cher.example").unwrap(), "xn--bcher-kva.example");
        assert_eq!(encode("B\u{DC}CHER\u{3002}de\u{FF0E}").unwrap(), "xn--bcher-kva.de.");
        assert_eq!(encode("\u{4F8B}\u{3048}.\u{30C6}\u{30B9}\u{30C8}").unwrap(), "xn--r8jz45g.xn--zckzah");
        assert_eq!(encode("fa\u{DF}.de").unwrap(), "fass.de");
        assert_eq!(encode("\u{2163}.example").unwrap(), "iv.example");
        assert_eq!(encode("\u{AD}ab\u{200B}c").unwrap(), "abc");
        assert_eq!(encode("\u{1D2C}x").unwrap(), "xn--x-p8l");
        // U+2F868 keeps its Unicode 3.2 decomposition, U+2136A.
        assert_eq!(encode("\u{2F868}").unwrap(), "xn--j74i");
        // NFKC turns the no-break space into an ASCII space, which nameprep allows.
        assert_eq!(encode("\u{E9}\u{A0}x").unwrap(), "xn-- x-9ia");
        assert_eq!(encode("\u{627}\u{644}\u{639}\u{631}\u{628}\u{64A}\u{629}").unwrap(), "xn--mgbcd4a2b0d2b");
    }

    #[test]
    fn reports_errors_like_python() {
        assert_eq!(err("a..b"), "'idna' codec can't encode character '\\x2e' in position 2: label empty");
        assert_eq!(err(&"a".repeat(64)), "'idna' codec can't encode characters in position 0-63: label too long");
        assert_eq!(err("\u{3002}"), "'idna' codec can't encode character '\\u3002' in position 0: label empty");
        assert_eq!(
            err("\u{E9}\u{200E}x"),
            "'idna' codec can't encode character '\\u200e' in position 1: Invalid character '\\u200e'"
        );
        assert_eq!(
            err("\u{E9}\u{FFFD}"),
            "'idna' codec can't encode character '\\ufffd' in position 1: Invalid character '\u{FFFD}'"
        );
        assert_eq!(
            err("\u{E9}\u{E0041}"),
            "'idna' codec can't encode character '\\U000e0041' in position 1: Invalid character '\\U000e0041'"
        );
        assert_eq!(
            err("x.\u{FDFA}\u{A0}"),
            "'idna' codec can't encode characters in position 20-20: Violation of BIDI requirement 3"
        );
        assert_eq!(
            err("\u{627}a"),
            "'idna' codec can't encode character '\\x61' in position 1: Violation of BIDI requirement 2"
        );
        assert_eq!(
            err("1\u{627}"),
            "'idna' codec can't encode character '\\x31' in position 0: Violation of BIDI requirement 3"
        );
        assert_eq!(
            err("XN--\u{E9}"),
            "'idna' codec can't encode characters in position 0-3: Label starts with ACE prefix"
        );
        assert_eq!(err(&"\u{E9}".repeat(60)), "'idna' codec can't encode characters in position 0-59: label too long");
        assert_eq!(err("a.\u{AD}"), "'idna' codec can't encode character '\\xad' in position 2: label empty");
    }
}
