//! Python object protocol over [`Value`]: subscription errors, `str()`, `repr()` and the
//! hashing used for `set`/`dict` keys.

use super::json::Value;
use super::{Exc, PyErr, PyResult, num, text};
use indexmap::IndexMap;
use indexmap::map::Entry;
use std::borrow::Cow;
use std::cmp::Ordering;

/// `obj[key]` for a string key, raising what CPython raises.
pub fn item<'a>(v: &'a Value, key: &str) -> PyResult<&'a Value> {
    match v {
        Value::Dict(d) => d.get(key).ok_or_else(|| PyErr::key(key)),
        Value::List(_) => Err(PyErr::type_error("list indices must be integers or slices, not str")),
        Value::Str(_) => Err(PyErr::type_error("string indices must be integers, not 'str'")),
        other => Err(PyErr::type_error(format!("'{}' object is not subscriptable", other.type_name()))),
    }
}

/// `obj[key]` that must be a `str`; anything else is reported like a failed string use.
pub fn str_item<'a>(v: &'a Value, key: &str) -> PyResult<&'a str> {
    let value = item(v, key)?;
    value.as_str().ok_or_else(|| expected_string(value))
}

/// `obj[key]` that must be a `list`.
pub fn list_item<'a>(v: &'a Value, key: &str) -> PyResult<&'a Vec<Value>> {
    let value = item(v, key)?;
    value.as_list().ok_or_else(|| PyErr::type_error(format!("'{}' object is not iterable", value.type_name())))
}

/// `for x in v`: a list's items, a dict's keys or a string's characters; other types
/// raise CPython's `TypeError`.
pub fn iterate(v: &Value) -> PyResult<Cow<'_, [Value]>> {
    match v {
        Value::List(items) => Ok(Cow::Borrowed(items)),
        Value::Dict(d) => Ok(Cow::Owned(d.keys().map(Value::from).collect())),
        Value::Str(s) => Ok(Cow::Owned(s.chars().map(|c| Value::Str(c.to_string())).collect())),
        other => Err(PyErr::type_error(format!("'{}' object is not iterable", other.type_name()))),
    }
}

/// The receiver of a `str` method call such as `v.lower()`: other types lack the method.
pub fn str_receiver<'a>(v: &'a Value, method: &str) -> PyResult<&'a str> {
    v.as_str().ok_or_else(|| {
        PyErr::new(Exc::AttributeError, format!("'{}' object has no attribute '{method}'", v.type_name()))
    })
}

/// The `TypeError` of `re` functions given a non-string.
pub fn expected_string(v: &Value) -> PyErr {
    PyErr::type_error(format!("expected string or bytes-like object, got '{}'", v.type_name()))
}

/// `str(v)`.
pub fn py_str(v: &Value) -> String {
    match v {
        Value::Str(s) => s.clone(),
        other => py_repr(other),
    }
}

/// `repr(v)`.
pub fn py_repr(v: &Value) -> String {
    match v {
        Value::Null => "None".to_owned(),
        Value::Bool(true) => "True".to_owned(),
        Value::Bool(false) => "False".to_owned(),
        Value::Int(i) => i.to_string(),
        Value::BigInt(s) => s.to_string(),
        Value::Float(f) => num::float_repr(*f),
        Value::Str(s) => text::repr_str(s),
        Value::List(items) => format!("[{}]", items.iter().map(py_repr).collect::<Vec<_>>().join(", ")),
        Value::Dict(d) => format!(
            "{{{}}}",
            d.iter().map(|(k, v)| format!("{}: {}", text::repr_str(k), py_repr(v))).collect::<Vec<_>>().join(", ")
        ),
    }
}

/// A hashable stand-in for a Python value, equal exactly when Python's `==` and `hash()`
/// would put two values in the same `set` slot (`1`, `1.0` and `True` coincide).
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum HashKey {
    None,
    Int(i128),
    /// An integer beyond `i128`, as its exact decimal digits.
    BigInt(String),
    Float(u64),
    Str(String),
}

/// `hash(v)` admissibility plus the key; lists and dicts are unhashable.
pub fn hash_key(v: &Value) -> PyResult<HashKey> {
    Ok(match v {
        Value::Null => HashKey::None,
        Value::Bool(b) => HashKey::Int(i128::from(*b)),
        Value::Int(i) => HashKey::Int(i128::from(*i)),
        Value::BigInt(s) => s.parse::<i128>().map_or_else(|_| HashKey::BigInt(s.to_string()), HashKey::Int),
        // An integral float equals the integer of the same value; `{:.0}` prints it exactly.
        Value::Float(f) if f.is_finite() && f.fract() == 0.0 => {
            let bound = 2f64.powi(127);
            if (-bound..bound).contains(f) { HashKey::Int(*f as i128) } else { HashKey::BigInt(format!("{f:.0}")) }
        }
        Value::Float(f) => HashKey::Float(f.to_bits()),
        Value::Str(s) => HashKey::Str(s.clone()),
        other => return Err(PyErr::type_error(format!("unhashable type: '{}'", other.type_name()))),
    })
}

/// The names in CPython's `TypeError` for an unsupported `<`.
fn unorderable(a: &Value, b: &Value) -> PyErr {
    PyErr::type_error(format!("'<' not supported between instances of '{}' and '{}'", a.type_name(), b.type_name()))
}

/// The exact order of an integer and a float, as Python compares them (no rounding);
/// `None` when the float is NaN.
pub(super) fn cmp_int_float(digits: &str, f: f64) -> Option<Ordering> {
    if f.is_nan() {
        return None;
    }
    if f.is_infinite() {
        return Some(if f > 0.0 { Ordering::Less } else { Ordering::Greater });
    }
    let whole = f.trunc();
    let order = cmp_decimal(digits, &format!("{whole:.0}"));
    Some(order.then(if f > whole {
        Ordering::Less
    } else if f < whole {
        Ordering::Greater
    } else {
        Ordering::Equal
    }))
}

/// Order two canonical decimal integers (optional `-`, no leading zeros).
fn cmp_decimal(a: &str, b: &str) -> Ordering {
    let (a_neg, a_digits) = a.strip_prefix('-').map_or((false, a), |d| (d != "0", d));
    let (b_neg, b_digits) = b.strip_prefix('-').map_or((false, b), |d| (d != "0", d));
    let magnitude = a_digits.len().cmp(&b_digits.len()).then_with(|| a_digits.cmp(b_digits));
    match (a_neg, b_neg) {
        (false, false) => magnitude,
        (true, true) => magnitude.reverse(),
        (false, true) => Ordering::Greater,
        (true, false) => Ordering::Less,
    }
}

/// Python's `a < b` for JSON values: strings by code point, numbers exactly (`bool` is
/// an `int`), lists lexicographically; every other pairing raises `TypeError`.
pub fn py_lt(a: &Value, b: &Value) -> PyResult<bool> {
    let integer = |v: &Value| match v {
        Value::Bool(x) => Some(i64::from(*x).to_string()),
        Value::Int(i) => Some(i.to_string()),
        Value::BigInt(s) => Some(s.to_string()),
        _ => None,
    };
    match (a, b) {
        (Value::Str(x), Value::Str(y)) => Ok(x < y),
        (Value::Float(x), Value::Float(y)) => Ok(x < y),
        // Comparisons with NaN are false, not errors.
        (Value::Float(x), other) => match integer(other) {
            Some(digits) => Ok(cmp_int_float(&digits, *x) == Some(Ordering::Greater)),
            None => Err(unorderable(a, b)),
        },
        (other, Value::Float(y)) => match integer(other) {
            Some(digits) => Ok(cmp_int_float(&digits, *y) == Some(Ordering::Less)),
            None => Err(unorderable(a, b)),
        },
        (Value::List(x), Value::List(y)) => {
            for (left, right) in x.iter().zip(y) {
                if !left.item_eq(right) {
                    return py_lt(left, right);
                }
            }
            Ok(x.len() < y.len())
        }
        _ => match (integer(a), integer(b)) {
            (Some(x), Some(y)) => Ok(cmp_decimal(&x, &y) == Ordering::Less),
            _ => Err(unorderable(a, b)),
        },
    }
}

/// Python's `item in container` for JSON containers: list equality, dict keys, substrings.
pub fn contains(container: &Value, item: &Value) -> PyResult<bool> {
    match container {
        Value::List(items) => Ok(items.iter().any(|x| x.item_eq(item))),
        Value::Dict(d) => {
            hash_key(item)?;
            Ok(item.as_str().is_some_and(|k| d.contains_key(k)))
        }
        Value::Str(s) => match item {
            Value::Str(needle) => Ok(s.contains(needle.as_str())),
            other => Err(PyErr::type_error(format!(
                "'in <string>' requires string as left operand, not {}",
                other.type_name()
            ))),
        },
        other => Err(PyErr::type_error(format!("argument of type '{}' is not iterable", other.type_name()))),
    }
}

/// A `dict` keyed by arbitrary hashable JSON values. The first key object stays; a later
/// assignment to an equal key (`1`, `1.0` and `True` are equal) replaces only the value.
#[derive(Clone, Debug, Default)]
pub struct KeyedDict(pub IndexMap<HashKey, (Value, Value)>);

impl KeyedDict {
    pub fn insert(&mut self, key: Value, value: Value) -> PyResult<()> {
        match self.0.entry(hash_key(&key)?) {
            Entry::Occupied(mut slot) => slot.get_mut().1 = value,
            Entry::Vacant(slot) => {
                slot.insert((key, value));
            }
        }
        Ok(())
    }

    pub fn get(&self, key: &Value) -> PyResult<Option<&Value>> {
        Ok(self.0.get(&hash_key(key)?).map(|(_, value)| value))
    }

    /// `d[key]`: a missing key raises `KeyError(key)`, whose `str()` is the key's `repr()`.
    pub fn subscript(&self, key: &Value) -> PyResult<&Value> {
        self.get(key)?.ok_or_else(|| PyErr::new(Exc::KeyError, py_repr(key)))
    }
}

/// `prefix + value`: only a `str` concatenates to a `str`.
pub fn concat(prefix: &str, value: &Value) -> PyResult<String> {
    match value {
        Value::Str(s) => Ok(format!("{prefix}{s}")),
        other => Err(PyErr::type_error(format!("can only concatenate str (not \"{}\") to str", other.type_name()))),
    }
}

/// `value.get(key)`: dictionaries only.
pub fn dict_get<'a>(value: &'a Value, key: &str) -> PyResult<Option<&'a Value>> {
    match value {
        Value::Dict(d) => Ok(d.get(key)),
        other => Err(PyErr::new(Exc::AttributeError, format!("'{}' object has no attribute 'get'", other.type_name()))),
    }
}

/// `value.get(key, default)`: dictionaries only.
pub fn get_or(value: &Value, key: &str, default: Value) -> PyResult<Value> {
    Ok(dict_get(value, key)?.cloned().unwrap_or(default))
}

/// Python's `a < b` for tuples: the first unequal pair (by `==`, identity first) decides
/// with `<`; otherwise the shorter tuple is smaller.
pub fn tuple_lt(a: &[Value], b: &[Value]) -> PyResult<bool> {
    for (x, y) in a.iter().zip(b) {
        if !x.item_eq(y) {
            return py_lt(x, y);
        }
    }
    Ok(a.len() < b.len())
}

/// `left + right` where `right` is a `str`: only a `str` concatenates; other types raise
/// CPython's `TypeError`.
pub fn add_str(left: &Value, right: &str) -> PyResult<String> {
    match left {
        Value::Str(s) => Ok(format!("{s}{right}")),
        Value::List(_) => Err(PyErr::type_error("can only concatenate list (not \"str\") to list")),
        other => {
            Err(PyErr::type_error(format!("unsupported operand type(s) for +: '{}' and 'str'", other.type_name())))
        }
    }
}
