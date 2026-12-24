//! `int()` parsing with CPython's rules, and the exact integer arithmetic the service needs
//! for counters restored from disk (a cached event id may exceed 64 bits, as Python allows).

use super::json::Value;
use super::{PyErr, PyResult, text};

/// `sys.get_int_max_str_digits()`: longer decimal strings are refused before conversion.
const MAX_STR_DIGITS: usize = 4300;

/// The first code point of every Unicode `Nd` block (ten consecutive digits 0-9), as of
/// Unicode 15.1, the database of CPython 3.13.
const DECIMAL_ZEROS: [u32; 68] = [
    0x30, 0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0,
    0xF20, 0x1040, 0x1090, 0x17E0, 0x1810, 0x1946, 0x19D0, 0x1A80, 0x1A90, 0x1B50, 0x1BB0, 0x1C40, 0x1C50, 0xA620,
    0xA8D0, 0xA900, 0xA9D0, 0xA9F0, 0xAA50, 0xABF0, 0xFF10, 0x104A0, 0x10D30, 0x11066, 0x110F0, 0x11136, 0x111D0,
    0x112F0, 0x11450, 0x114D0, 0x11650, 0x116C0, 0x11730, 0x118E0, 0x11950, 0x11C50, 0x11D50, 0x11DA0, 0x11F50,
    0x16A60, 0x16AC0, 0x16B50, 0x1D7CE, 0x1D7D8, 0x1D7E2, 0x1D7EC, 0x1D7F6, 0x1E140, 0x1E2F0, 0x1E4F0, 0x1E950,
    0x1FBF0,
];

/// `unicodedata.decimal(c)`: the value of a decimal digit in any script.
pub fn decimal_value(c: char) -> Option<u8> {
    let code = u32::from(c);
    let block = DECIMAL_ZEROS.partition_point(|&zero| zero <= code);
    let zero = DECIMAL_ZEROS[block.checked_sub(1)?];
    u8::try_from(code - zero).ok().filter(|&digit| digit < 10)
}

/// `str.isdigit()`: decimal digits plus the other `Numeric_Type=Digit` characters. Callers
/// pass ISO-8859-1 header text, where those are the superscripts ¹, ² and ³.
pub fn latin1_isdigit(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_digit() || matches!(c, '\u{b2}' | '\u{b3}' | '\u{b9}'))
}

/// A syntactically valid integer literal: its sign and its digits without underscores.
struct Literal {
    negative: bool,
    digits: Vec<u8>,
}

enum Scan {
    Valid(Literal),
    Invalid,
}

/// `Py_ISSPACE`: the C locale's whitespace.
fn c_space(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c)
}

fn digit_value(byte: u8) -> u32 {
    match byte {
        b'0'..=b'9' => u32::from(byte - b'0'),
        b'a'..=b'z' => u32::from(byte - b'a') + 10,
        b'A'..=b'Z' => u32::from(byte - b'A') + 10,
        _ => 37,
    }
}

/// `PyLong_FromString` over an ASCII buffer: surrounding whitespace, one sign, a `0x`
/// prefix in base 16, and single underscores between digits.
fn scan(bytes: &[u8], base: u32) -> Scan {
    let mut p = 0;
    while p < bytes.len() && c_space(bytes[p]) {
        p += 1;
    }
    let mut negative = false;
    if p < bytes.len() && matches!(bytes[p], b'+' | b'-') {
        negative = bytes[p] == b'-';
        p += 1;
    }
    if base == 16 && bytes.len() >= p + 2 && bytes[p] == b'0' && matches!(bytes[p + 1], b'x' | b'X') {
        p += 2;
        if bytes.get(p) == Some(&b'_') {
            p += 1;
        }
    }
    if bytes.get(p) == Some(&b'_') {
        return Scan::Invalid;
    }
    let start = p;
    let mut previous = 0u8;
    let mut digits = Vec::new();
    while p < bytes.len() && (digit_value(bytes[p]) < base || bytes[p] == b'_') {
        if bytes[p] == b'_' {
            if previous == b'_' {
                return Scan::Invalid;
            }
        } else {
            digits.push(bytes[p]);
        }
        previous = bytes[p];
        p += 1;
    }
    if previous == b'_' || p == start {
        return Scan::Invalid;
    }
    while p < bytes.len() && c_space(bytes[p]) {
        p += 1;
    }
    if p != bytes.len() {
        return Scan::Invalid;
    }
    Scan::Valid(Literal { negative, digits })
}

/// The canonical decimal form of a sign and digit string: no leading zeros, no `-0`.
fn canonical(negative: bool, digits: &[u8]) -> String {
    let start = digits.iter().position(|&d| d != b'0').unwrap_or(digits.len());
    let magnitude = std::str::from_utf8(&digits[start..]).unwrap_or_default();
    match (magnitude.is_empty(), negative) {
        (true, _) => "0".to_owned(),
        (false, true) => format!("-{magnitude}"),
        (false, false) => magnitude.to_owned(),
    }
}

/// An integer as a JSON value: `Int` within 64 bits, `BigInt` beyond.
pub fn int_value(decimal: String) -> Value {
    match decimal.parse::<i64>() {
        Ok(i) => Value::Int(i),
        Err(_) => Value::BigInt(decimal.into_boxed_str()),
    }
}

/// `int(s)` for a `str`: digits of any script, Unicode whitespace around them, CPython's
/// error messages (the literal's `repr()` is cut at 200 characters).
pub fn parse_int(s: &str) -> PyResult<Value> {
    let mut ascii = Vec::with_capacity(s.len());
    for c in s.chars() {
        if u32::from(c) < 127 {
            ascii.push(c as u8);
        } else if text::is_space(c) {
            ascii.push(b' ');
        } else if let Some(digit) = decimal_value(c) {
            ascii.push(b'0' + digit);
        } else {
            ascii.push(b'?');
            break;
        }
    }
    match scan(&ascii, 10) {
        Scan::Valid(literal) if literal.digits.len() > MAX_STR_DIGITS => Err(PyErr::value(format!(
            "Exceeds the limit ({MAX_STR_DIGITS} digits) for integer string conversion: value has {} digits; \
             use sys.set_int_max_str_digits() to increase the limit",
            literal.digits.len()
        ))),
        Scan::Valid(literal) => Ok(int_value(canonical(literal.negative, &literal.digits))),
        Scan::Invalid => Err(PyErr::value(format!(
            "invalid literal for int() with base 10: {}",
            text::prefix_chars(&text::repr_str(s), 200)
        ))),
    }
}

/// `int(line, 16)` for `bytes`, saturated to `i128`: the HTTP chunk-size reader only
/// compares the result with byte counts, where anything beyond 2^127 behaves the same.
pub fn parse_hex_bytes(bytes: &[u8]) -> Option<i128> {
    let Scan::Valid(literal) = scan(bytes, 16) else {
        return None;
    };
    let mut value: i128 = 0;
    for &digit in &literal.digits {
        value = value.saturating_mul(16).saturating_add(i128::from(digit_value(digit)));
    }
    Some(if literal.negative { -value } else { value })
}

/// The sign and magnitude digits of an integer value (`bool` counts as an `int`).
fn decimal_parts(v: &Value) -> Option<(bool, String)> {
    let text = match v {
        Value::Bool(b) => i64::from(*b).to_string(),
        Value::Int(i) => i.to_string(),
        Value::BigInt(s) => s.to_string(),
        _ => return None,
    };
    Some(match text.strip_prefix('-') {
        Some(magnitude) => (true, magnitude.to_owned()),
        None => (false, text),
    })
}

fn add_magnitudes(a: &str, b: &str) -> String {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut out = Vec::with_capacity(a.len().max(b.len()) + 1);
    let mut carry = 0;
    for i in 0..a.len().max(b.len()) {
        let x = if i < a.len() { a[a.len() - 1 - i] - b'0' } else { 0 };
        let y = if i < b.len() { b[b.len() - 1 - i] - b'0' } else { 0 };
        let sum = x + y + carry;
        out.push(b'0' + sum % 10);
        carry = sum / 10;
    }
    if carry > 0 {
        out.push(b'0' + carry);
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

/// `a - b` for magnitudes with `a >= b`.
fn sub_magnitudes(a: &str, b: &str) -> String {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut out = Vec::with_capacity(a.len());
    let mut borrow = 0i8;
    for i in 0..a.len() {
        let x = (a[a.len() - 1 - i] - b'0') as i8;
        let y = if i < b.len() { (b[b.len() - 1 - i] - b'0') as i8 } else { 0 };
        let mut difference = x - y - borrow;
        borrow = 0;
        if difference < 0 {
            difference += 10;
            borrow = 1;
        }
        out.push(b'0' + difference as u8);
    }
    out.reverse();
    canonical(false, &out)
}

fn cmp_magnitudes(a: &str, b: &str) -> std::cmp::Ordering {
    let a = a.trim_start_matches('0');
    let b = b.trim_start_matches('0');
    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
}

/// `a + b` for Python integers; `None` when `a` is not an integer.
pub fn int_add(a: &Value, b: i64) -> Option<Value> {
    if let Value::Int(x) = a
        && let Some(sum) = x.checked_add(b)
    {
        return Some(Value::Int(sum));
    }
    let (a_negative, a_magnitude) = decimal_parts(a)?;
    let (b_negative, b_magnitude) = decimal_parts(&Value::Int(b))?;
    let decimal = if a_negative == b_negative {
        canonical(a_negative, add_magnitudes(&a_magnitude, &b_magnitude).as_bytes())
    } else if cmp_magnitudes(&a_magnitude, &b_magnitude) == std::cmp::Ordering::Less {
        canonical(b_negative, sub_magnitudes(&b_magnitude, &a_magnitude).as_bytes())
    } else {
        canonical(a_negative, sub_magnitudes(&a_magnitude, &b_magnitude).as_bytes())
    };
    Some(int_value(decimal))
}

/// `type(v) is int`: integers, but not `bool`.
pub fn is_int(v: &Value) -> bool {
    matches!(v, Value::Int(_) | Value::BigInt(_))
}

/// `v < 0` for an integer value.
pub fn is_negative(v: &Value) -> bool {
    match v {
        Value::Int(i) => *i < 0,
        Value::BigInt(s) => s.starts_with('-'),
        _ => false,
    }
}

/// An integer value clamped into `lo..=hi`, as `min(hi, max(lo, v))` computes it.
pub fn clamp_to(v: &Value, lo: i64, hi: i64) -> i64 {
    match v {
        Value::Int(i) => (*i).clamp(lo, hi),
        Value::BigInt(s) if s.starts_with('-') => lo,
        Value::BigInt(_) => hi,
        Value::Bool(b) => i64::from(*b).clamp(lo, hi),
        _ => lo,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn literals_follow_cpython() {
        assert_eq!(parse_int(" 12 ").unwrap(), Value::Int(12));
        assert_eq!(parse_int("+1_000").unwrap(), Value::Int(1000));
        assert_eq!(parse_int("-0").unwrap(), Value::Int(0));
        assert_eq!(parse_int("\u{663}\u{a0}").unwrap(), Value::Int(3));
        assert_eq!(parse_int("99999999999999999999").unwrap(), Value::BigInt("99999999999999999999".into()));
        assert_eq!(parse_int("1__0").unwrap_err().msg, "invalid literal for int() with base 10: '1__0'");
        assert_eq!(parse_int("_1").unwrap_err().msg, "invalid literal for int() with base 10: '_1'");
        assert_eq!(parse_int("").unwrap_err().msg, "invalid literal for int() with base 10: ''");
        assert!(parse_int(&"1".repeat(4301)).unwrap_err().msg.starts_with("Exceeds the limit (4300 digits)"));
        assert_eq!(parse_hex_bytes(b"1a\r\n"), Some(26));
        assert_eq!(parse_hex_bytes(b"0x_ff"), Some(255));
        assert_eq!(parse_hex_bytes(b"-5"), Some(-5));
        assert_eq!(parse_hex_bytes(b"\r\n"), None);
    }

    #[test]
    fn arithmetic_is_exact() {
        assert_eq!(int_add(&Value::Int(i64::MAX), 1), Some(Value::BigInt("9223372036854775808".into())));
        assert_eq!(int_add(&Value::BigInt("-9223372036854775809".into()), 1), Some(Value::Int(i64::MIN)));
        assert_eq!(
            int_add(&Value::BigInt("99999999999999999999".into()), 1),
            Some(int_value("1".to_owned() + &"0".repeat(20)))
        );
        assert_eq!(int_add(&Value::Bool(true), 1), Some(Value::Int(2)));
        assert_eq!(int_add(&Value::Str("1".into()), 1), None);
    }
}
