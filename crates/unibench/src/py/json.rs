//! JSON parsing and serialisation that reproduces CPython 3.13's `json` module.
//!
//! The evidence pipeline compares generated files byte for byte with the
//! committed ones, and the local API returns Python's decoder messages in its
//! error bodies, so this module follows the C accelerator (`_json.c`) and the
//! pure-Python encoder exactly: duplicate keys keep their first position and
//! their last value, numbers keep the int/float distinction, floats use
//! `float.__repr__`, and `NaN`/`Infinity` are accepted and emitted.

use indexmap::IndexMap;
use std::fmt;

/// A JSON object in insertion order, like a Python `dict`.
pub type Dict = IndexMap<String, Value>;

/// A decoded JSON value, mirroring the Python objects `json.loads` returns.
#[derive(Clone, Debug)]
pub enum Value {
    Null,
    Bool(bool),
    Int(i64),
    /// An integer literal outside the `i64` range, kept verbatim: Python ints are unbounded.
    BigInt(Box<str>),
    Float(f64),
    Str(String),
    List(Vec<Value>),
    Dict(Dict),
}

impl Value {
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::Str(s) => Some(s),
            _ => None,
        }
    }
    pub fn as_dict(&self) -> Option<&Dict> {
        match self {
            Value::Dict(d) => Some(d),
            _ => None,
        }
    }
    pub fn as_dict_mut(&mut self) -> Option<&mut Dict> {
        match self {
            Value::Dict(d) => Some(d),
            _ => None,
        }
    }
    pub fn as_list(&self) -> Option<&Vec<Value>> {
        match self {
            Value::List(l) => Some(l),
            _ => None,
        }
    }
    pub fn as_list_mut(&mut self) -> Option<&mut Vec<Value>> {
        match self {
            Value::List(l) => Some(l),
            _ => None,
        }
    }
    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Value::Bool(b) => Some(*b),
            _ => None,
        }
    }
    /// `isinstance(v, int) and not isinstance(v, bool)` with an `i64` payload.
    pub fn as_int(&self) -> Option<i64> {
        match self {
            Value::Int(i) => Some(*i),
            _ => None,
        }
    }
    /// The value as a Python number (`int`, `float` or `bool`) converted to `f64`.
    pub fn as_number(&self) -> Option<f64> {
        match self {
            Value::Int(i) => Some(*i as f64),
            Value::Float(f) => Some(*f),
            Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
            Value::BigInt(s) => s.parse::<f64>().ok(),
            _ => None,
        }
    }
    /// `isinstance(v, (int, float)) and not isinstance(v, bool)`.
    pub fn is_real_number(&self) -> bool {
        matches!(self, Value::Int(_) | Value::Float(_) | Value::BigInt(_))
    }
    pub fn is_null(&self) -> bool {
        matches!(self, Value::Null)
    }
    /// Python truthiness.
    pub fn truthy(&self) -> bool {
        match self {
            Value::Null => false,
            Value::Bool(b) => *b,
            Value::Int(i) => *i != 0,
            Value::BigInt(_) => true,
            Value::Float(f) => *f != 0.0,
            Value::Str(s) => !s.is_empty(),
            Value::List(l) => !l.is_empty(),
            Value::Dict(d) => !d.is_empty(),
        }
    }
    /// The Python type name, as used in `TypeError` messages.
    pub fn type_name(&self) -> &'static str {
        match self {
            Value::Null => "NoneType",
            Value::Bool(_) => "bool",
            Value::Int(_) | Value::BigInt(_) => "int",
            Value::Float(_) => "float",
            Value::Str(_) => "str",
            Value::List(_) => "list",
            Value::Dict(_) => "dict",
        }
    }
    /// `d.get(key)` for dictionaries; `None` for every other type.
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.as_dict().and_then(|d| d.get(key))
    }
    pub fn get_mut(&mut self, key: &str) -> Option<&mut Value> {
        self.as_dict_mut().and_then(|d| d.get_mut(key))
    }
    /// `d.get(key)` as a string slice when the value is a `str`.
    pub fn get_str(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(Value::as_str)
    }
    /// The number of items, like Python `len()` on str (code points), list and dict.
    pub fn py_len(&self) -> Option<usize> {
        match self {
            Value::Str(s) => Some(s.chars().count()),
            Value::List(l) => Some(l.len()),
            Value::Dict(d) => Some(d.len()),
            _ => None,
        }
    }
}

impl Value {
    /// `PyObject_RichCompareBool(a, b, Py_EQ)`, the comparison Python applies to container
    /// items, `in` and tuple elements: identity first. `json.loads` returns one shared NaN
    /// object, so NaN items match each other there although `nan == nan` is false.
    pub fn item_eq(&self, other: &Value) -> bool {
        matches!((self, other), (Value::Float(a), Value::Float(b)) if a.is_nan() && b.is_nan()) || self == other
    }
}

impl PartialEq for Value {
    /// Python `==`: `1 == 1.0 == True`, integers and floats compare exactly, NaN is unequal
    /// to itself (but see [`Value::item_eq`] for items) and dict order is ignored.
    fn eq(&self, other: &Value) -> bool {
        use Value::*;
        match (self, other) {
            (Null, Null) => true,
            (Str(a), Str(b)) => a == b,
            (List(a), List(b)) => a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.item_eq(y)),
            (Dict(a), Dict(b)) => a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_some_and(|w| v.item_eq(w))),
            (BigInt(a), BigInt(b)) => a == b,
            (BigInt(a), Int(i)) | (Int(i), BigInt(a)) => **a == *i.to_string(),
            (BigInt(a), Float(f)) | (Float(f), BigInt(a)) => {
                super::obj::cmp_int_float(a, *f) == Some(std::cmp::Ordering::Equal)
            }
            (BigInt(_), _) | (_, BigInt(_)) => false,
            (Int(a), Int(b)) => a == b,
            (Bool(a), Bool(b)) => a == b,
            (Int(a), Bool(b)) | (Bool(b), Int(a)) => *a == i64::from(*b),
            (Float(a), Float(b)) => a == b,
            (Float(f), Int(i)) | (Int(i), Float(f)) => float_eq_int(*f, *i),
            (Float(f), Bool(b)) | (Bool(b), Float(f)) => *f == if *b { 1.0 } else { 0.0 },
            _ => false,
        }
    }
}

/// Exact comparison of a float with an integer, as Python performs it.
fn float_eq_int(f: f64, i: i64) -> bool {
    if !f.is_finite() || f.fract() != 0.0 {
        return false;
    }
    // Every integral f64 in (-2^63, 2^63) converts to i64 exactly.
    const TWO_POW_63: f64 = (1u64 << 63) as f64;
    if !(-TWO_POW_63..TWO_POW_63).contains(&f) {
        return false;
    }
    f as i64 == i
}

macro_rules! from_int {
    ($($t:ty),*) => {$(
        impl From<$t> for Value {
            fn from(v: $t) -> Value { Value::Int(v as i64) }
        }
    )*};
}
from_int!(i8, i16, i32, i64, u8, u16, u32, usize);

impl From<u64> for Value {
    fn from(v: u64) -> Value {
        match i64::try_from(v) {
            Ok(i) => Value::Int(i),
            Err(_) => Value::BigInt(v.to_string().into_boxed_str()),
        }
    }
}
impl From<f64> for Value {
    fn from(v: f64) -> Value {
        Value::Float(v)
    }
}
impl From<bool> for Value {
    fn from(v: bool) -> Value {
        Value::Bool(v)
    }
}
impl From<&str> for Value {
    fn from(v: &str) -> Value {
        Value::Str(v.to_owned())
    }
}
impl From<String> for Value {
    fn from(v: String) -> Value {
        Value::Str(v)
    }
}
impl From<&String> for Value {
    fn from(v: &String) -> Value {
        Value::Str(v.clone())
    }
}
impl From<Dict> for Value {
    fn from(v: Dict) -> Value {
        Value::Dict(v)
    }
}
impl<T: Into<Value>> From<Vec<T>> for Value {
    fn from(v: Vec<T>) -> Value {
        Value::List(v.into_iter().map(Into::into).collect())
    }
}
impl<T: Into<Value>> From<Option<T>> for Value {
    fn from(v: Option<T>) -> Value {
        v.map_or(Value::Null, Into::into)
    }
}

/// Build a [`Value::Dict`] in insertion order: `pydict! { "a" => 1, "b" => "x" }`.
#[macro_export]
macro_rules! pydict {
    () => { $crate::py::json::Value::Dict($crate::py::json::Dict::new()) };
    ($($k:expr => $v:expr),+ $(,)?) => {{
        let mut d = $crate::py::json::Dict::new();
        $( d.insert(::std::string::String::from($k), $crate::py::json::Value::from($v)); )+
        $crate::py::json::Value::Dict(d)
    }};
}

/// Build a [`Value::List`]: `pylist![1, "x", Value::Null]`.
#[macro_export]
macro_rules! pylist {
    () => { $crate::py::json::Value::List(::std::vec::Vec::new()) };
    ($($v:expr),+ $(,)?) => { $crate::py::json::Value::List(vec![$($crate::py::json::Value::from($v)),+]) };
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

/// The exception `json.loads` would raise, rendered like `str(exc)`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JsonError {
    /// The full Python message, e.g. `Expecting value: line 1 column 1 (char 0)`.
    pub message: String,
    /// `JSONDecodeError` (a `ValueError`) versus a plain `ValueError` or `RecursionError`.
    pub kind: JsonErrorKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JsonErrorKind {
    Decode,
    Value,
    Recursion,
    UnicodeDecode,
}

impl fmt::Display for JsonError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for JsonError {}

/// CPython 3.13 decodes nested containers until its C recursion budget (10000) runs out,
/// so the limit depends on the C frames already on the caller's stack: the pipeline's call
/// paths decode 9997 levels and raise `RecursionError` when the 9998th container opens.
pub const MAX_DEPTH: usize = 9997;
const INT_MAX_STR_DIGITS: usize = 4300;

enum Fail {
    /// `StopIteration(idx)`: no value starts at this byte offset.
    Stop(usize),
    /// `JSONDecodeError(msg, doc, pos)` with a byte offset.
    Decode(&'static str, usize),
    Plain(JsonError),
}

struct Scanner<'a> {
    s: &'a str,
    b: &'a [u8],
    /// The deepest nesting that decodes; one more container raises `RecursionError`.
    max_depth: usize,
}

#[inline]
fn is_ws(c: u8) -> bool {
    matches!(c, b' ' | b'\t' | b'\n' | b'\r')
}

impl<'a> Scanner<'a> {
    fn skip_ws(&self, mut i: usize) -> usize {
        while i < self.b.len() && is_ws(self.b[i]) {
            i += 1;
        }
        i
    }

    /// `scan_once` of the C scanner, written iteratively so that nesting depth costs heap
    /// rather than stack. Containers deeper than CPython's C recursion limit fail the same way.
    fn scan_once(&mut self, start: usize) -> Result<(Value, usize), Fail> {
        enum Frame {
            List(Vec<Value>),
            Dict(Dict, String),
        }
        let b = self.b;
        let n = b.len();
        let mut stack: Vec<Frame> = Vec::new();
        let mut idx = start;
        'value: loop {
            // Parse the value that starts at `idx`.
            if idx >= n {
                return Err(Fail::Stop(idx));
            }
            let (mut val, mut next) = match b[idx] {
                b'"' => {
                    let (s, e) = self.scan_string(idx + 1)?;
                    (Value::Str(s), e)
                }
                b'{' => {
                    Self::enter(stack.len(), self.max_depth, "object")?;
                    let i = self.skip_ws(idx + 1);
                    if i < n && b[i] == b'}' {
                        (Value::Dict(Dict::new()), i + 1)
                    } else {
                        let (key, i) = self.object_key(i)?;
                        stack.push(Frame::Dict(Dict::new(), key));
                        idx = i;
                        continue 'value;
                    }
                }
                b'[' => {
                    Self::enter(stack.len(), self.max_depth, "array")?;
                    let i = self.skip_ws(idx + 1);
                    if i < n && b[i] == b']' {
                        (Value::List(Vec::new()), i + 1)
                    } else {
                        stack.push(Frame::List(Vec::new()));
                        idx = i;
                        continue 'value;
                    }
                }
                b'n' if b[idx..].starts_with(b"null") => (Value::Null, idx + 4),
                b't' if b[idx..].starts_with(b"true") => (Value::Bool(true), idx + 4),
                b'f' if b[idx..].starts_with(b"false") => (Value::Bool(false), idx + 5),
                b'N' if b[idx..].starts_with(b"NaN") => (Value::Float(f64::NAN), idx + 3),
                b'I' if b[idx..].starts_with(b"Infinity") => (Value::Float(f64::INFINITY), idx + 8),
                b'-' if b[idx..].starts_with(b"-Infinity") => (Value::Float(f64::NEG_INFINITY), idx + 9),
                _ => self.match_number(idx)?,
            };
            // Hand the finished value to the enclosing containers.
            loop {
                match stack.last_mut() {
                    None => return Ok((val, next)),
                    Some(Frame::List(items)) => {
                        items.push(val);
                        let i = self.skip_ws(next);
                        if i < n && b[i] == b']' {
                            let Some(Frame::List(items)) = stack.pop() else { unreachable!() };
                            val = Value::List(items);
                            next = i + 1;
                            continue;
                        }
                        if i >= n || b[i] != b',' {
                            return Err(Fail::Decode("Expecting ',' delimiter", i));
                        }
                        let j = self.skip_ws(i + 1);
                        if j < n && b[j] == b']' {
                            return Err(Fail::Decode("Illegal trailing comma before end of array", i));
                        }
                        idx = j;
                        continue 'value;
                    }
                    Some(Frame::Dict(d, key)) => {
                        // `dict[key] = value`: a repeated key keeps its first position and its last value.
                        d.insert(std::mem::take(key), val);
                        let i = self.skip_ws(next);
                        if i < n && b[i] == b'}' {
                            let Some(Frame::Dict(d, _)) = stack.pop() else { unreachable!() };
                            val = Value::Dict(d);
                            next = i + 1;
                            continue;
                        }
                        if i >= n || b[i] != b',' {
                            return Err(Fail::Decode("Expecting ',' delimiter", i));
                        }
                        let j = self.skip_ws(i + 1);
                        if j < n && b[j] == b'}' {
                            return Err(Fail::Decode("Illegal trailing comma before end of object", i));
                        }
                        let (k, j) = self.object_key(j)?;
                        *key = k;
                        idx = j;
                        continue 'value;
                    }
                }
            }
        }
    }

    /// Read `"key"` and the `:` delimiter; return the key and the start of its value.
    fn object_key(&self, idx: usize) -> Result<(String, usize), Fail> {
        let b = self.b;
        let n = b.len();
        if idx >= n || b[idx] != b'"' {
            return Err(Fail::Decode("Expecting property name enclosed in double quotes", idx));
        }
        let (key, next) = self.scan_string(idx + 1)?;
        let i = self.skip_ws(next);
        if i >= n || b[i] != b':' {
            return Err(Fail::Decode("Expecting ':' delimiter", i));
        }
        Ok((key, self.skip_ws(i + 1)))
    }

    fn enter(open: usize, max_depth: usize, what: &str) -> Result<(), Fail> {
        if open >= max_depth {
            return Err(Fail::Plain(JsonError {
                message: format!("maximum recursion depth exceeded while decoding a JSON {what} from a unicode string"),
                kind: JsonErrorKind::Recursion,
            }));
        }
        Ok(())
    }

    fn match_number(&self, start: usize) -> Result<(Value, usize), Fail> {
        let b = self.b;
        let n = b.len();
        let digit = |i: usize| i < n && b[i].is_ascii_digit();
        let mut idx = start;
        if b[idx] == b'-' {
            idx += 1;
            if idx >= n {
                return Err(Fail::Stop(start));
            }
        }
        if (b'1'..=b'9').contains(&b[idx]) {
            idx += 1;
            while digit(idx) {
                idx += 1;
            }
        } else if b[idx] == b'0' {
            idx += 1;
        } else {
            return Err(Fail::Stop(start));
        }
        let mut is_float = false;
        if idx + 1 < n && b[idx] == b'.' && b[idx + 1].is_ascii_digit() {
            is_float = true;
            idx += 2;
            while digit(idx) {
                idx += 1;
            }
        }
        if idx + 1 < n && (b[idx] == b'e' || b[idx] == b'E') {
            let e_start = idx;
            idx += 1;
            if idx + 1 < n && (b[idx] == b'-' || b[idx] == b'+') {
                idx += 1;
            }
            while digit(idx) {
                idx += 1;
            }
            if b[idx - 1].is_ascii_digit() {
                is_float = true;
            } else {
                idx = e_start;
            }
        }
        let text = &self.s[start..idx];
        if is_float {
            // Rust's parser is correctly rounded like Python's and overflows to infinity.
            let f: f64 = text.parse().unwrap_or(f64::INFINITY);
            return Ok((Value::Float(f), idx));
        }
        Ok((parse_int_literal(text).map_err(Fail::Plain)?, idx))
    }

    fn scan_string(&self, end0: usize) -> Result<(String, usize), Fail> {
        let s = self.s;
        let b = self.b;
        let n = b.len();
        let begin = end0 - 1;
        let mut out = String::new();
        let mut end = end0;
        loop {
            let mut next = end;
            while next < n {
                let d = b[next];
                if d == b'"' || d == b'\\' {
                    break;
                }
                if d <= 0x1f {
                    return Err(Fail::Decode("Invalid control character at", next));
                }
                next += 1;
            }
            if next >= n {
                return Err(Fail::Decode("Unterminated string starting at", begin));
            }
            out.push_str(&s[end..next]);
            if b[next] == b'"' {
                return Ok((out, next + 1));
            }
            // Backslash escape.
            next += 1;
            if next == n {
                return Err(Fail::Decode("Unterminated string starting at", begin));
            }
            let c = b[next];
            if c != b'u' {
                end = next + 1;
                let ch = match c {
                    b'"' => '"',
                    b'\\' => '\\',
                    b'/' => '/',
                    b'b' => '\u{8}',
                    b'f' => '\u{c}',
                    b'n' => '\n',
                    b'r' => '\r',
                    b't' => '\t',
                    _ => return Err(Fail::Decode("Invalid \\escape", end - 2)),
                };
                out.push(ch);
                continue;
            }
            next += 1;
            end = next + 4;
            if end >= n {
                return Err(Fail::Decode("Invalid \\uXXXX escape", next - 1));
            }
            let mut c1: u32 = 0;
            for &byte in &b[next..end] {
                match hex_digit(byte) {
                    Some(v) => c1 = (c1 << 4) | v,
                    None => return Err(Fail::Decode("Invalid \\uXXXX escape", end - 5)),
                }
            }
            next = end;
            let mut code = c1;
            if (0xd800..=0xdbff).contains(&c1) && end + 6 < n && b[next] == b'\\' && b[next + 1] == b'u' {
                let pair_end = end + 6;
                let mut c2: u32 = 0;
                for &byte in &b[next + 2..pair_end] {
                    match hex_digit(byte) {
                        Some(v) => c2 = (c2 << 4) | v,
                        None => return Err(Fail::Decode("Invalid \\uXXXX escape", pair_end - 5)),
                    }
                }
                if (0xdc00..=0xdfff).contains(&c2) {
                    code = 0x10000 + (((c1 - 0xd800) << 10) | (c2 - 0xdc00));
                    end = pair_end;
                }
            }
            // Python keeps a lone surrogate in `str`; a Rust string cannot hold one, so it
            // becomes U+FFFD and decoding continues exactly as Python's would.
            out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
        }
    }
}

fn hex_digit(c: u8) -> Option<u32> {
    match c {
        b'0'..=b'9' => Some(u32::from(c - b'0')),
        b'a'..=b'f' => Some(u32::from(c - b'a' + 10)),
        b'A'..=b'F' => Some(u32::from(c - b'A' + 10)),
        _ => None,
    }
}

/// `int(text)` for a JSON integer literal (`-?(0|[1-9][0-9]*)`).
fn parse_int_literal(text: &str) -> Result<Value, JsonError> {
    if let Ok(i) = text.parse::<i64>() {
        return Ok(Value::Int(i));
    }
    let digits = text.trim_start_matches('-').len();
    if digits > INT_MAX_STR_DIGITS {
        return Err(JsonError {
            message: format!(
                "Exceeds the limit ({INT_MAX_STR_DIGITS} digits) for integer string conversion: value has {digits} digits; use sys.set_int_max_str_digits() to increase the limit"
            ),
            kind: JsonErrorKind::Value,
        });
    }
    Ok(Value::BigInt(text.into()))
}

/// Convert a byte offset into Python's (char index, line, column) triple.
fn position(doc: &str, byte_pos: usize) -> (usize, usize, usize) {
    let byte_pos = byte_pos.min(doc.len());
    let before = &doc[..byte_pos];
    let pos = before.chars().count();
    let lineno = before.bytes().filter(|&c| c == b'\n').count() + 1;
    let colno = match before.rfind('\n') {
        Some(nl) => before[nl + 1..].chars().count() + 1,
        None => pos + 1,
    };
    (pos, lineno, colno)
}

fn decode_error(msg: &str, doc: &str, byte_pos: usize) -> JsonError {
    let (pos, lineno, colno) = position(doc, byte_pos);
    JsonError { message: format!("{msg}: line {lineno} column {colno} (char {pos})"), kind: JsonErrorKind::Decode }
}

fn fail_to_error(fail: Fail, doc: &str) -> JsonError {
    match fail {
        Fail::Stop(idx) => decode_error("Expecting value", doc, idx),
        Fail::Decode(msg, idx) => decode_error(msg, doc, idx),
        Fail::Plain(e) => e,
    }
}

/// `json.loads(s)` for a `str` argument.
pub fn loads(s: &str) -> Result<Value, JsonError> {
    loads_within(s, MAX_DEPTH)
}

/// [`loads`] on a call path where CPython decodes `max_depth` nested containers.
pub fn loads_within(s: &str, max_depth: usize) -> Result<Value, JsonError> {
    if s.starts_with('\u{feff}') {
        return Err(decode_error("Unexpected UTF-8 BOM (decode using utf-8-sig)", s, 0));
    }
    let mut sc = Scanner { s, b: s.as_bytes(), max_depth };
    let start = sc.skip_ws(0);
    let (value, end) = sc.scan_once(start).map_err(|f| fail_to_error(f, s))?;
    let end = sc.skip_ws(end);
    if end != s.len() {
        return Err(decode_error("Extra data", s, end));
    }
    Ok(value)
}

/// `json.JSONDecoder().raw_decode(s, idx)` with byte offsets in and out.
pub fn raw_decode(s: &str, idx: usize) -> Result<(Value, usize), JsonError> {
    raw_decode_within(s, idx, MAX_DEPTH)
}

/// [`raw_decode`] on a call path where CPython decodes `max_depth` nested containers.
pub fn raw_decode_within(s: &str, idx: usize, max_depth: usize) -> Result<(Value, usize), JsonError> {
    let mut sc = Scanner { s, b: s.as_bytes(), max_depth };
    sc.scan_once(idx).map_err(|f| fail_to_error(f, s))
}

/// `json.loads(b)` for a `bytes` argument: detect UTF-8/16/32 like `json.detect_encoding`.
pub fn loads_bytes(b: &[u8]) -> Result<Value, JsonError> {
    loads_bytes_within(b, MAX_DEPTH)
}

/// [`loads_bytes`] on a call path where CPython decodes `max_depth` nested containers.
pub fn loads_bytes_within(b: &[u8], max_depth: usize) -> Result<Value, JsonError> {
    let text = decode_json_bytes(b)?;
    loads_within(&text, max_depth)
}

fn decode_json_bytes(b: &[u8]) -> Result<String, JsonError> {
    const BOM32_BE: &[u8] = b"\x00\x00\xfe\xff";
    const BOM32_LE: &[u8] = b"\xff\xfe\x00\x00";
    if let Some(rest) = b.strip_prefix(b"\xef\xbb\xbf") {
        return decode_utf8(rest, "utf-8-sig", 3);
    }
    if b.starts_with(BOM32_BE) || b.starts_with(BOM32_LE) {
        return decode_utf32(b, None);
    }
    if b.starts_with(b"\xfe\xff") || b.starts_with(b"\xff\xfe") {
        return decode_utf16(b, None);
    }
    if b.len() >= 4 {
        if b[0] == 0 {
            return if b[1] == 0 { decode_utf32(b, Some(true)) } else { decode_utf16(b, Some(true)) };
        }
        if b[1] == 0 {
            return if b[2] == 0 && b[3] == 0 { decode_utf32(b, Some(false)) } else { decode_utf16(b, Some(false)) };
        }
    } else if b.len() == 2 {
        if b[0] == 0 {
            return decode_utf16(b, Some(true));
        }
        if b[1] == 0 {
            return decode_utf16(b, Some(false));
        }
    }
    decode_utf8(b, "utf-8", 0)
}

fn unicode_error(codec: &str, b: &[u8], start: usize, end: usize, reason: &str) -> JsonError {
    let message = if end - start == 1 {
        format!("'{codec}' codec can't decode byte 0x{:02x} in position {start}: {reason}", b[start])
    } else {
        format!("'{codec}' codec can't decode bytes in position {start}-{}: {reason}", end - 1)
    };
    JsonError { message, kind: JsonErrorKind::UnicodeDecode }
}

/// UTF-8 decoding with CPython's error ranges and reasons. `offset` shifts the reported
/// positions (the BOM consumed by `utf-8-sig`). `json.loads` decodes with `surrogatepass`,
/// which admits UTF-8-encoded surrogates; they become U+FFFD here (see `scan_string`).
pub(crate) fn decode_utf8(b: &[u8], codec: &str, offset: usize) -> Result<String, JsonError> {
    decode_utf8_with(b, codec, offset, true)
}

/// `bytes.decode("utf-8")` with the default `strict` error handler.
pub fn decode_utf8_strict(b: &[u8]) -> Result<String, JsonError> {
    decode_utf8_with(b, "utf-8", 0, false)
}

fn decode_utf8_with(b: &[u8], codec: &str, offset: usize, surrogatepass: bool) -> Result<String, JsonError> {
    let mut out = String::with_capacity(b.len());
    let mut p = 0;
    loop {
        match std::str::from_utf8(&b[p..]) {
            Ok(s) => {
                out.push_str(s);
                return Ok(out);
            }
            Err(e) => {
                let good = p + e.valid_up_to();
                out.push_str(std::str::from_utf8(&b[p..good]).unwrap_or_default());
                let surrogate = surrogatepass
                    && e.error_len() == Some(1)
                    && b[good] == 0xed
                    && good + 2 < b.len()
                    && (0xa0..=0xbf).contains(&b[good + 1])
                    && (0x80..=0xbf).contains(&b[good + 2]);
                if surrogate {
                    out.push('\u{fffd}');
                    p = good + 3;
                    continue;
                }
                let (len, reason) = match e.error_len() {
                    None => (b.len() - good, "unexpected end of data"),
                    Some(len) if len == 1 && !(0xc2..=0xf4).contains(&b[good]) => (1, "invalid start byte"),
                    Some(len) => (len, "invalid continuation byte"),
                };
                let at = good + offset;
                let full = if offset > 0 { [&b"\xef\xbb\xbf"[..], b].concat() } else { b.to_vec() };
                return Err(unicode_error(codec, &full, at, at + len, reason));
            }
        }
    }
}

fn decode_utf16(b: &[u8], big_endian: Option<bool>) -> Result<String, JsonError> {
    let (be, body, codec, skip) = match big_endian {
        Some(true) => (true, b, "utf-16-be", 0),
        Some(false) => (false, b, "utf-16-le", 0),
        None => {
            let be = b.starts_with(b"\xfe\xff");
            (be, &b[2..], "utf-16", 2)
        }
    };
    let units = body.len() / 2;
    let mut out = String::new();
    let mut i = 0;
    while i < units {
        let at = |k: usize| {
            let pair = [body[2 * k], body[2 * k + 1]];
            if be { u16::from_be_bytes(pair) } else { u16::from_le_bytes(pair) }
        };
        let u = at(i);
        if (0xd800..0xdc00).contains(&u) && i + 1 < units && (0xdc00..0xe000).contains(&at(i + 1)) {
            let c = 0x10000 + ((u32::from(u) - 0xd800) << 10) + (u32::from(at(i + 1)) - 0xdc00);
            out.push(char::from_u32(c).unwrap_or('\u{fffd}'));
            i += 2;
            continue;
        }
        match char::from_u32(u32::from(u)) {
            Some(c) => out.push(c),
            None => {
                let start = skip + 2 * i;
                return Err(unicode_error(codec, b, start, start + 2, "illegal UTF-16 surrogate"));
            }
        }
        i += 1;
    }
    if body.len() % 2 == 1 {
        let start = skip + body.len() - 1;
        return Err(unicode_error(codec, b, start, start + 1, "truncated data"));
    }
    Ok(out)
}

fn decode_utf32(b: &[u8], big_endian: Option<bool>) -> Result<String, JsonError> {
    let (be, body, codec, skip) = match big_endian {
        Some(true) => (true, b, "utf-32-be", 0),
        Some(false) => (false, b, "utf-32-le", 0),
        None => {
            let be = b.starts_with(b"\x00\x00\xfe\xff");
            (be, &b[4..], "utf-32", 4)
        }
    };
    let mut out = String::new();
    let whole = body.len() / 4;
    for i in 0..whole {
        let quad = [body[4 * i], body[4 * i + 1], body[4 * i + 2], body[4 * i + 3]];
        let v = if be { u32::from_be_bytes(quad) } else { u32::from_le_bytes(quad) };
        match char::from_u32(v) {
            Some(c) => out.push(c),
            None => {
                let start = skip + 4 * i;
                return Err(unicode_error(codec, b, start, start + 4, "code point not in range(0x110000)"));
            }
        }
    }
    if body.len() % 4 != 0 {
        let start = skip + 4 * whole;
        return Err(unicode_error(codec, b, start, b.len(), "truncated data"));
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/// Options of `json.dumps`, defaulting to Python's defaults.
#[derive(Clone, Copy, Debug)]
pub struct Dump {
    indent: Option<usize>,
    separators: Option<(&'static str, &'static str)>,
    ensure_ascii: bool,
    sort_keys: bool,
}

/// Find the first non-finite float, which `allow_nan=False` rejects.
fn first_non_finite(value: &Value) -> Option<f64> {
    match value {
        Value::Float(f) if !f.is_finite() => Some(*f),
        Value::List(items) => items.iter().find_map(first_non_finite),
        Value::Dict(d) => d.values().find_map(first_non_finite),
        _ => None,
    }
}

impl Default for Dump {
    fn default() -> Self {
        Dump { indent: None, separators: None, ensure_ascii: true, sort_keys: false }
    }
}

impl Dump {
    /// `json.dumps(obj)` defaults: ASCII output, `", "` and `": "` separators.
    pub fn new() -> Self {
        Self::default()
    }
    pub fn indent(mut self, n: usize) -> Self {
        self.indent = Some(n);
        self
    }
    pub fn separators(mut self, item: &'static str, key: &'static str) -> Self {
        self.separators = Some((item, key));
        self
    }
    pub fn ensure_ascii(mut self, on: bool) -> Self {
        self.ensure_ascii = on;
        self
    }
    pub fn sort_keys(mut self, on: bool) -> Self {
        self.sort_keys = on;
        self
    }

    /// `json.dumps(..., allow_nan=False)`: NaN and infinities raise `ValueError`.
    pub fn dumps_strict(&self, value: &Value) -> Result<String, JsonError> {
        if let Some(f) = first_non_finite(value) {
            return Err(JsonError {
                message: format!("Out of range float values are not JSON compliant: {}", super::num::float_repr(f)),
                kind: JsonErrorKind::Value,
            });
        }
        Ok(self.dumps(value))
    }

    pub fn dumps(&self, value: &Value) -> String {
        let (item_sep, key_sep) =
            self.separators.unwrap_or(if self.indent.is_some() { (",", ": ") } else { (", ", ": ") });
        let mut out = String::new();
        self.write(&mut out, value, 0, item_sep, key_sep);
        out
    }

    fn newline(&self, out: &mut String, level: usize) {
        if let Some(width) = self.indent {
            out.push('\n');
            for _ in 0..width * level {
                out.push(' ');
            }
        }
    }

    fn write(&self, out: &mut String, value: &Value, level: usize, item_sep: &str, key_sep: &str) {
        match value {
            Value::Null => out.push_str("null"),
            Value::Bool(true) => out.push_str("true"),
            Value::Bool(false) => out.push_str("false"),
            Value::Int(i) => out.push_str(&i.to_string()),
            Value::BigInt(s) => out.push_str(s),
            Value::Float(f) => out.push_str(&float_json(*f)),
            Value::Str(s) => encode_string(out, s, self.ensure_ascii),
            Value::List(items) => {
                if items.is_empty() {
                    out.push_str("[]");
                    return;
                }
                out.push('[');
                self.newline(out, level + 1);
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push_str(item_sep);
                        self.newline(out, level + 1);
                    }
                    self.write(out, item, level + 1, item_sep, key_sep);
                }
                self.newline(out, level);
                out.push(']');
            }
            Value::Dict(d) => {
                if d.is_empty() {
                    out.push_str("{}");
                    return;
                }
                out.push('{');
                self.newline(out, level + 1);
                let mut entries: Vec<(&String, &Value)> = d.iter().collect();
                if self.sort_keys {
                    entries.sort_by(|a, b| a.0.cmp(b.0));
                }
                for (i, (k, v)) in entries.into_iter().enumerate() {
                    if i > 0 {
                        out.push_str(item_sep);
                        self.newline(out, level + 1);
                    }
                    encode_string(out, k, self.ensure_ascii);
                    out.push_str(key_sep);
                    self.write(out, v, level + 1, item_sep, key_sep);
                }
                self.newline(out, level);
                out.push('}');
            }
        }
    }
}

/// `json.dumps(value)` with Python's defaults.
pub fn dumps(value: &Value) -> String {
    Dump::new().dumps(value)
}

fn float_json(f: f64) -> String {
    if f.is_nan() {
        "NaN".to_owned()
    } else if f == f64::INFINITY {
        "Infinity".to_owned()
    } else if f == f64::NEG_INFINITY {
        "-Infinity".to_owned()
    } else {
        super::num::float_repr(f)
    }
}

/// `encode_basestring_ascii` / `encode_basestring`, quotes included.
pub fn encode_string(out: &mut String, s: &str, ensure_ascii: bool) {
    use std::fmt::Write as _;
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c if ensure_ascii && (c as u32) > 0x7e => {
                let n = c as u32;
                if n < 0x10000 {
                    let _ = write!(out, "\\u{n:04x}");
                } else {
                    let v = n - 0x10000;
                    let _ = write!(out, "\\u{:04x}\\u{:04x}", 0xd800 | ((v >> 10) & 0x3ff), 0xdc00 | (v & 0x3ff));
                }
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_keys_keep_first_position_last_value() {
        let v = loads(r#"{"a": 1, "b": 2, "a": 3}"#).unwrap();
        assert_eq!(dumps(&v), r#"{"a": 3, "b": 2}"#);
    }

    #[test]
    fn decoder_messages_match_python() {
        let cases = [
            ("", "Expecting value: line 1 column 1 (char 0)"),
            ("{", "Expecting property name enclosed in double quotes: line 1 column 2 (char 1)"),
            ("[1,]", "Illegal trailing comma before end of array: line 1 column 3 (char 2)"),
            ("{\"a\" 1}", "Expecting ':' delimiter: line 1 column 6 (char 5)"),
            ("[1 2]", "Expecting ',' delimiter: line 1 column 4 (char 3)"),
            ("\"abc", "Unterminated string starting at: line 1 column 1 (char 0)"),
            ("1 2", "Extra data: line 1 column 3 (char 2)"),
            ("\n\n  x", "Expecting value: line 3 column 3 (char 4)"),
        ];
        for (doc, message) in cases {
            assert_eq!(loads(doc).unwrap_err().message, message, "{doc:?}");
        }
    }

    #[test]
    fn encoder_matches_python_defaults() {
        let v = loads("{\"x\": [1, 2.5, 1e16, 1e-05, \"\u{e9}\\u2028\", true, null], \"y\": {}}").unwrap();
        assert_eq!(dumps(&v), "{\"x\": [1, 2.5, 1e+16, 1e-05, \"\\u00e9\\u2028\", true, null], \"y\": {}}");
        assert_eq!(
            Dump::new().indent(2).ensure_ascii(false).dumps(&v),
            "{\n  \"x\": [\n    1,\n    2.5,\n    1e+16,\n    1e-05,\n    \"\u{e9}\u{2028}\",\n    true,\n    null\n  ],\n  \"y\": {}\n}"
        );
    }

    #[test]
    fn python_equality() {
        assert_eq!(Value::Int(1), Value::Float(1.0));
        assert_eq!(Value::Bool(true), Value::Int(1));
        assert_ne!(Value::Float(f64::NAN), Value::Float(f64::NAN));
        assert_eq!(loads(r#"{"a":1,"b":2}"#).unwrap(), loads(r#"{"b":2,"a":1}"#).unwrap());
    }
}
