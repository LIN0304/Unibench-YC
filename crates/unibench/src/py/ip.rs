//! `ipaddress.ip_address()` of Python 3.13: which strings are IPv4 or IPv6 addresses, and
//! their values. Rejections carry the one message `ip_address` raises for any spelling it
//! cannot parse.

use super::{PyErr, PyResult, text};

/// A parsed address. An IPv6 scope (`%eth0`) is kept as written.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum IpAddress {
    V4(u32),
    V6(u128, Option<String>),
}

/// `ipaddress.ip_address(address)` for a string.
pub fn ip_address(address: &str) -> PyResult<IpAddress> {
    if let Some(value) = ipv4(address) {
        return Ok(IpAddress::V4(value));
    }
    if let Some((value, scope)) = ipv6(address) {
        return Ok(IpAddress::V6(value, scope));
    }
    Err(PyErr::value(format!("{} does not appear to be an IPv4 or IPv6 address", text::repr_str(address))))
}

/// `IPv4Address(s)`: four dotted decimal octets, ASCII digits only, at most three digits,
/// no leading zeros, each at most 255.
pub fn ipv4(s: &str) -> Option<u32> {
    let octets: Vec<&str> = s.split('.').collect();
    if s.is_empty() || octets.len() != 4 {
        return None;
    }
    let mut value = 0u32;
    for octet in octets {
        if octet.is_empty() || !octet.bytes().all(|b| b.is_ascii_digit()) || octet.len() > 3 {
            return None;
        }
        if octet != "0" && octet.starts_with('0') {
            return None;
        }
        let n: u32 = octet.parse().ok()?;
        if n > 255 {
            return None;
        }
        value = value << 8 | n;
    }
    Some(value)
}

/// One group of four hex digits at most (an empty group is not a number).
fn hextet(s: &str) -> Option<u128> {
    if s.is_empty() || s.len() > 4 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    u128::from_str_radix(s, 16).ok()
}

const HEXTET_COUNT: usize = 8;

/// `IPv6Address(s)`: `_split_scope_id` and `_ip_int_from_string`, including `::`
/// compression and a trailing embedded IPv4 address.
pub fn ipv6(s: &str) -> Option<(u128, Option<String>)> {
    if s.contains('/') {
        return None;
    }
    let (address, scope) = match s.split_once('%') {
        None => (s, None),
        Some((_, scope)) if scope.is_empty() || scope.contains('%') => return None,
        Some((address, scope)) => (address, Some(scope.to_owned())),
    };
    if address.is_empty() || address.chars().count() > 45 {
        return None;
    }
    let max_parts = HEXTET_COUNT + 1;
    let mut parts: Vec<String> = address.splitn(max_parts + 1, ':').map(str::to_owned).collect();
    if parts.len() < 3 {
        return None;
    }
    if parts.last().is_some_and(|last| last.contains('.')) {
        let embedded = ipv4(&parts.pop()?)?;
        parts.push(format!("{:x}", embedded >> 16 & 0xFFFF));
        parts.push(format!("{:x}", embedded & 0xFFFF));
    }
    if parts.len() > max_parts {
        return None;
    }
    let mut skip_index = None;
    for (i, part) in parts.iter().enumerate().take(parts.len() - 1).skip(1) {
        if part.is_empty() {
            if skip_index.is_some() {
                return None;
            }
            skip_index = Some(i);
        }
    }
    let (hi, lo, skipped) = match skip_index {
        Some(skip) => {
            let mut hi = skip;
            let mut lo = parts.len() - skip - 1;
            if parts[0].is_empty() {
                hi -= 1;
                if hi != 0 {
                    return None;
                }
            }
            if parts[parts.len() - 1].is_empty() {
                lo -= 1;
                if lo != 0 {
                    return None;
                }
            }
            if hi + lo >= HEXTET_COUNT {
                return None;
            }
            (hi, lo, HEXTET_COUNT - (hi + lo))
        }
        None => {
            if parts.len() != HEXTET_COUNT || parts[0].is_empty() || parts[HEXTET_COUNT - 1].is_empty() {
                return None;
            }
            (HEXTET_COUNT, 0, 0)
        }
    };
    let mut value: u128 = 0;
    for part in &parts[..hi] {
        value = value << 16 | hextet(part)?;
    }
    value = value.checked_shl(16 * skipped as u32).unwrap_or(0);
    for part in &parts[parts.len() - lo..] {
        value = value << 16 | hextet(part)?;
    }
    Some((value, scope))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_ipaddress() {
        assert_eq!(ip_address("1.2.3.4"), Ok(IpAddress::V4(0x0102_0304)));
        for bad in ["01.2.3.4", "1.2.3", "256.1.1.1", "1.2.3.4/8", "", "1.2.3.\u{0664}", ":::", "1::2::3", "12345::"] {
            assert!(ip_address(bad).is_err(), "{bad}");
        }
        assert_eq!(ip_address("::"), Ok(IpAddress::V6(0, None)));
        assert_eq!(ip_address("::1"), Ok(IpAddress::V6(1, None)));
        assert_eq!(ip_address("fe80::1%eth0"), Ok(IpAddress::V6(0xfe80 << 112 | 1, Some("eth0".into()))));
        assert_eq!(ip_address("::ffff:1.2.3.4"), Ok(IpAddress::V6(0xffff_0102_0304, None)));
        assert_eq!(ip_address("1:2:3:4:5:6:7:8"), Ok(IpAddress::V6(0x0001_0002_0003_0004_0005_0006_0007_0008, None)));
        assert!(ip_address("1:2:3:4:5:6:7:8:9").is_err());
        assert!(ip_address("1:2:3:4:5:6:7::").is_ok());
        assert!(ip_address("::1:2:3:4:5:6:7:8").is_err());
        assert!(ip_address(":1:2:3:4:5:6:7").is_err());
        assert!(ip_address("fe80::1%").is_err());
        assert_eq!(ip_address("x").unwrap_err().msg, "'x' does not appear to be an IPv4 or IPv6 address");
    }
}
