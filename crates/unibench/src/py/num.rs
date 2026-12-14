//! Python number formatting: `float.__repr__`, `format(x, ",")`, `format(x, "g")`; and
//! `float()` of matched digits.

use super::{Exc, PyErr, PyResult, decimal_value, text};

/// `float(n)` for an integer held as its decimal digits: correctly rounded, and CPython's
/// `OverflowError` when it rounds beyond the largest double.
pub fn int_to_float(digits: &str) -> PyResult<f64> {
    match digits.parse::<f64>() {
        Ok(f) if f.is_finite() => Ok(f),
        _ => Err(PyErr::new(Exc::OverflowError, "int too large to convert to float")),
    }
}

/// `float(s)` for the text of a numeric regex match: Unicode decimal digits count as their
/// ASCII values, as CPython maps them before parsing. A digit run too long for a finite
/// double becomes infinity rather than an error, as in Python.
pub fn py_float(number: &str) -> PyResult<f64> {
    let ascii: String = number.chars().map(|c| decimal_value(c).map_or(c, |d| char::from(b'0' + d as u8))).collect();
    ascii.parse().map_err(|_| PyErr::value(format!("could not convert string to float: {}", text::repr_str(number))))
}

/// `repr(x)` for a Python float (shortest round-trip digits, CPython's exponent rules).
pub fn float_repr(x: f64) -> String {
    if x.is_nan() {
        return "nan".to_owned();
    }
    if x.is_infinite() {
        return if x > 0.0 { "inf" } else { "-inf" }.to_owned();
    }
    if x == 0.0 {
        return if x.is_sign_negative() { "-0.0" } else { "0.0" }.to_owned();
    }
    let (digits, decpt) = shortest_digits(x.abs());
    let mut out = String::new();
    if x.is_sign_negative() {
        out.push('-');
    }
    let n = digits.len() as i32;
    if decpt <= -4 || decpt > 16 {
        out.push_str(&digits[..1]);
        if n > 1 {
            out.push('.');
            out.push_str(&digits[1..]);
        }
        let e = decpt - 1;
        out.push('e');
        out.push(if e < 0 { '-' } else { '+' });
        out.push_str(&format!("{:02}", e.abs()));
    } else if decpt <= 0 {
        out.push_str("0.");
        out.extend(std::iter::repeat_n('0', (-decpt) as usize));
        out.push_str(&digits);
    } else if decpt >= n {
        out.push_str(&digits);
        out.extend(std::iter::repeat_n('0', (decpt - n) as usize));
        out.push_str(".0");
    } else {
        out.push_str(&digits[..decpt as usize]);
        out.push('.');
        out.push_str(&digits[decpt as usize..]);
    }
    out
}

/// The shortest round-trip decimal digits of a finite positive `x` and the position of the
/// decimal point relative to them (`0.d1d2… × 10^decpt`), like `_Py_dg_dtoa` mode 0.
/// Ryū breaks exact ties toward the even digit, as David Gay's dtoa does; the standard
/// library's formatter rounds those ties up, which differs from `repr` in rare cases.
pub fn shortest_digits(x: f64) -> (String, i32) {
    let mut buffer = ryu::Buffer::new();
    let text = buffer.format_finite(x);
    let (mantissa, exp) = match text.split_once('e') {
        Some((m, e)) => (m, e.parse::<i32>().expect("integer exponent")),
        None => (text, 0),
    };
    let (int_part, frac_part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let mut digits = format!("{int_part}{frac_part}");
    let mut decpt = int_part.len() as i32 + exp;
    let lead = digits.len() - digits.trim_start_matches('0').len();
    digits.drain(..lead);
    decpt -= lead as i32;
    while digits.len() > 1 && digits.ends_with('0') {
        digits.pop();
    }
    (digits, decpt)
}

/// `format(n, ",")` for an integer.
pub fn int_thousands(n: i64) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::new();
    if n < 0 {
        out.push('-');
    }
    let len = digits.len();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (len - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// `format(x, "g")` for a float (precision 6, trailing zeros removed).
pub fn float_g(x: f64) -> String {
    format_g(x, 6, false)
}

/// `%g`-style formatting with `precision` significant digits; `alternate` keeps trailing zeros.
pub fn format_g(x: f64, precision: usize, alternate: bool) -> String {
    if x.is_nan() {
        return "nan".to_owned();
    }
    if x.is_infinite() {
        return if x > 0.0 { "inf" } else { "-inf" }.to_owned();
    }
    let p = precision.max(1);
    if x == 0.0 {
        let sign = if x.is_sign_negative() { "-" } else { "" };
        return if alternate { format!("{sign}0.{}", "0".repeat(p - 1)) } else { format!("{sign}0") };
    }
    // Round to `p` significant digits first, then choose the notation from the exponent.
    let sci = format!("{:.*e}", p - 1, x.abs());
    let (mantissa, exp) = sci.split_once('e').expect("exponent");
    let exp: i32 = exp.parse().expect("integer exponent");
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let sign = if x.is_sign_negative() { "-" } else { "" };
    let mut body = if exp < -4 || exp >= p as i32 {
        let mut m = digits[..1].to_owned();
        if digits.len() > 1 {
            m.push('.');
            m.push_str(&digits[1..]);
        }
        if !alternate {
            trim_fraction(&mut m);
        }
        format!("{m}e{}{:02}", if exp < 0 { '-' } else { '+' }, exp.abs())
    } else {
        let decpt = exp + 1;
        let mut m = if decpt <= 0 {
            format!("0.{}{}", "0".repeat((-decpt) as usize), digits)
        } else if decpt as usize >= digits.len() {
            format!("{}{}", digits, "0".repeat(decpt as usize - digits.len()))
        } else {
            format!("{}.{}", &digits[..decpt as usize], &digits[decpt as usize..])
        };
        if !alternate {
            trim_fraction(&mut m);
        }
        m
    };
    body.insert_str(0, sign);
    body
}

fn trim_fraction(m: &mut String) {
    if m.contains('.') {
        while m.ends_with('0') {
            m.pop();
        }
        if m.ends_with('.') {
            m.pop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repr_matches_python() {
        let cases = [
            (0.1, "0.1"),
            (100.0, "100.0"),
            (1e16, "1e+16"),
            (1e15, "1000000000000000.0"),
            (1e-5, "1e-05"),
            (0.0001, "0.0001"),
            (123456789.125, "123456789.125"),
            (-2.5, "-2.5"),
            (5e-324, "5e-324"),
            (1.7976931348623157e308, "1.7976931348623157e+308"),
            (0.30000000000000004, "0.30000000000000004"),
        ];
        for (x, want) in cases {
            assert_eq!(float_repr(x), want);
        }
    }

    #[test]
    fn grouping_and_general_format() {
        assert_eq!(int_thousands(1234567), "1,234,567");
        assert_eq!(int_thousands(-999), "-999");
        assert_eq!(float_g(0.5), "0.5");
        assert_eq!(float_g(1234567.0), "1.23457e+06");
        assert_eq!(float_g(0.0001), "0.0001");
        assert_eq!(float_g(0.00001), "1e-05");
        assert_eq!(float_g(2.0), "2");
    }
}
