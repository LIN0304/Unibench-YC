//! Python-compatible building blocks.
//!
//! The Rust port must reproduce the committed evidence files byte for byte and keep the
//! local API's documented messages, so the semantics Python supplied implicitly (JSON
//! formatting, `str` whitespace rules, `html.parser` tokenisation, `urllib.parse`) are
//! reimplemented here and checked against CPython 3.13 output.

pub mod dt;
pub mod entities;
pub mod html;
pub mod httpmsg;
pub mod idna;
mod idna_tables;
pub mod int;
pub mod ip;
pub mod json;
pub mod mimetypes;
pub mod num;
pub mod obj;
pub mod re;
pub mod sort;
pub mod text;
pub mod textwrap;
pub mod unicode_tables;
pub mod url;
pub mod zipfile;

use std::fmt;

/// The Python exception class a failure corresponds to. Callers that mirrored Python's
/// `except (ValueError, TypeError)` clauses match on this to keep the same control flow.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Exc {
    ValueError,
    TypeError,
    KeyError,
    IndexError,
    AttributeError,
    OverflowError,
    OSError,
    TimeoutError,
    RecursionError,
    UnicodeDecodeError,
    /// Raised by the `idna` codec for hostnames it cannot encode.
    UnicodeEncodeError,
    AssertionError,
    StopIteration,
    NotImplementedError,
    RuntimeError,
    /// `zipfile.BadZipFile`, raised for archives that cannot be read back intact.
    BadZipFile,
    /// `json.JSONDecodeError`, a `ValueError` subclass outside the builtins.
    JSONDecodeError,
    /// `backend.advisory.AdvisoryValidationError`, a `ValueError` subclass: malformed input.
    AdvisoryValidationError,
    /// `backend.advisory.AdvisoryEvidenceUnavailable`, a `RuntimeError` subclass: repository
    /// evidence could not be loaded.
    AdvisoryEvidenceUnavailable,
    /// `http.client.HTTPException` and its subclasses (`BadStatusLine`, `IncompleteRead`,
    /// `LineTooLong`, `InvalidURL`): a malformed exchange with a source server.
    HTTPException,
    /// `ssl.SSLError`: the TLS handshake or record layer failed (an `OSError` subclass).
    SSLError,
}

impl Exc {
    /// `issubclass(self, base)` for the classes the pipeline raises and catches.
    pub fn is_a(self, base: Exc) -> bool {
        self == base
            || matches!(
                (self, base),
                (
                    Exc::UnicodeDecodeError
                        | Exc::UnicodeEncodeError
                        | Exc::JSONDecodeError
                        | Exc::AdvisoryValidationError,
                    Exc::ValueError
                ) | (Exc::TimeoutError | Exc::SSLError, Exc::OSError)
                    | (
                        Exc::RecursionError | Exc::NotImplementedError | Exc::AdvisoryEvidenceUnavailable,
                        Exc::RuntimeError
                    )
            )
    }
}

/// A raised exception: its class and `str(exc)`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PyErr {
    pub exc: Exc,
    pub msg: String,
}

impl PyErr {
    pub fn new(exc: Exc, msg: impl Into<String>) -> Self {
        PyErr { exc, msg: msg.into() }
    }
    pub fn value(msg: impl Into<String>) -> Self {
        Self::new(Exc::ValueError, msg)
    }
    pub fn type_error(msg: impl Into<String>) -> Self {
        Self::new(Exc::TypeError, msg)
    }
    /// `KeyError(key)`: `str()` of a KeyError is the `repr()` of its key.
    pub fn key(key: &str) -> Self {
        Self::new(Exc::KeyError, text::repr_str(key))
    }
    pub fn os(msg: impl Into<String>) -> Self {
        Self::new(Exc::OSError, msg)
    }
    /// True for `ValueError` and its subclasses (`JSONDecodeError`, the Unicode errors).
    pub fn is_value_error(&self) -> bool {
        self.exc.is_a(Exc::ValueError)
    }
}

impl fmt::Display for PyErr {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.msg)
    }
}

impl std::error::Error for PyErr {}

impl From<json::JsonError> for PyErr {
    fn from(e: json::JsonError) -> Self {
        let exc = match e.kind {
            json::JsonErrorKind::Decode => Exc::JSONDecodeError,
            json::JsonErrorKind::Value => Exc::ValueError,
            json::JsonErrorKind::UnicodeDecode => Exc::UnicodeDecodeError,
            json::JsonErrorKind::Recursion => Exc::RecursionError,
        };
        PyErr { exc, msg: e.message }
    }
}

impl From<std::io::Error> for PyErr {
    fn from(e: std::io::Error) -> Self {
        PyErr::os(e.to_string())
    }
}

pub type PyResult<T> = Result<T, PyErr>;

/// The ASCII digit for a Unicode decimal digit (category Nd, Unicode 15.1 as CPython
/// 3.13 uses), or `None`.
pub fn decimal_value(c: char) -> Option<u32> {
    let cp = u32::from(c);
    let zeros = unicode_tables::DECIMAL_ZEROS;
    let idx = zeros.partition_point(|&zero| zero <= cp);
    let zero = *zeros.get(idx.checked_sub(1)?)?;
    (cp - zero < 10).then_some(cp - zero)
}

/// `int(s)` for a `str` (base 10): surrounding whitespace, a sign, Unicode decimal digits
/// with single underscores between them, at most 4300 digits. Returns the canonical decimal,
/// or `None` where Python raises `ValueError`.
pub fn int_from_str(s: &str) -> Option<String> {
    // `_PyUnicode_TransformDecimalAndSpaceToASCII`: ASCII stays, other whitespace becomes a
    // space and other decimal digits become ASCII ones; anything else is invalid.
    let mut ascii = String::with_capacity(s.len());
    for c in s.chars() {
        if u32::from(c) < 127 {
            ascii.push(c);
        } else if text::is_space(c) {
            ascii.push(' ');
        } else {
            ascii.push(char::from(b'0' + decimal_value(c)? as u8));
        }
    }
    // `PyLong_FromString`: ASCII whitespace, sign, digits and underscores, whitespace.
    let space = |c: char| matches!(c, ' ' | '\t' | '\n' | '\x0b' | '\x0c' | '\r');
    let body = ascii.trim_start_matches(space);
    let (negative, body) = match body.as_bytes().first() {
        Some(b'-') => (true, &body[1..]),
        Some(b'+') => (false, &body[1..]),
        _ => (false, body),
    };
    let bytes = body.as_bytes();
    if !bytes.first().is_some_and(u8::is_ascii_digit) {
        return None;
    }
    let mut digits = String::new();
    let mut end = 0;
    while end < bytes.len() {
        if bytes[end].is_ascii_digit() {
            digits.push(char::from(bytes[end]));
        } else if !(bytes[end] == b'_' && bytes.get(end + 1).is_some_and(u8::is_ascii_digit)) {
            break;
        }
        end += 1;
    }
    if !body[end..].chars().all(space) || digits.len() > 4300 {
        return None;
    }
    Some(match digits.trim_start_matches('0') {
        "" => "0".to_owned(),
        magnitude if negative => format!("-{magnitude}"),
        magnitude => magnitude.to_owned(),
    })
}

/// A regex character class body matching exactly the characters `decimal_value` accepts:
/// Python's `\d` for `str` patterns.
pub fn re_digit_class() -> String {
    unicode_tables::DECIMAL_ZEROS.iter().map(|&zero| format!("\\x{{{zero:X}}}-\\x{{{:X}}}", zero + 9)).collect()
}

/// `int(s)` for a string of Unicode decimal digits (what a `\d+` match captures), with
/// CPython's 4300-digit limit. Values beyond `i64` become `Value::BigInt`.
pub fn int_from_decimal(s: &str) -> PyResult<json::Value> {
    let ascii: String = s.chars().map(|c| decimal_value(c).map_or('?', |d| char::from(b'0' + d as u8))).collect();
    if ascii.is_empty() || ascii.contains('?') {
        return Err(PyErr::value(format!("invalid literal for int() with base 10: {}", text::repr_str(s))));
    }
    let digits = ascii.trim_start_matches('0');
    match int_from_ascii_digits(&ascii)? {
        Some(n) if i64::try_from(n).is_ok() => Ok(json::Value::Int(n as i64)),
        _ => Ok(json::Value::BigInt(digits.into())),
    }
}

/// `int(digits)` for a run of ASCII decimal digits, enforcing CPython's 4300-digit limit.
/// Returns `None` (after the limit check) when the value does not fit in `u64`.
pub fn int_from_ascii_digits(digits: &str) -> PyResult<Option<u64>> {
    if digits.len() > 4300 {
        return Err(PyErr::value(format!(
            "Exceeds the limit (4300 digits) for integer string conversion: value has {} digits; use sys.set_int_max_str_digits() to increase the limit",
            digits.len()
        )));
    }
    Ok(digits.parse::<u64>().ok())
}
