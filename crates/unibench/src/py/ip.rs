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

impl IpAddress {
    /// `.is_global` (Python 3.13): outside every IANA special-purpose block that is not
    /// globally reachable, and outside `100.64.0.0/10`. An IPv4-mapped IPv6 address
    /// answers for its IPv4 address.
    pub fn is_global(&self) -> bool {
        match self {
            IpAddress::V4(address) => !in_v4(*address, 0x6440_0000, 10) && !v4_private(*address),
            IpAddress::V6(address, _) => {
                if address >> 32 == 0xFFFF {
                    return IpAddress::V4(*address as u32).is_global();
                }
                let private = V6_PRIVATE.iter().any(|&(net, len)| in_v6(*address, net, len))
                    && !V6_PRIVATE_EXCEPTIONS.iter().any(|&(net, len)| in_v6(*address, net, len));
                !private
            }
        }
    }
}

fn in_v4(address: u32, network: u32, prefix: u32) -> bool {
    prefix == 0 || address >> (32 - prefix) == network >> (32 - prefix)
}

fn in_v6(address: u128, network: u128, prefix: u32) -> bool {
    prefix == 0 || address >> (128 - prefix) == network >> (128 - prefix)
}

/// `_IPv4Constants._private_networks`, less `_private_networks_exceptions`.
fn v4_private(address: u32) -> bool {
    const PRIVATE: [(u32, u32); 14] = [
        (0x0000_0000, 8),  // 0.0.0.0/8
        (0x0A00_0000, 8),  // 10.0.0.0/8
        (0x7F00_0000, 8),  // 127.0.0.0/8
        (0xA9FE_0000, 16), // 169.254.0.0/16
        (0xAC10_0000, 12), // 172.16.0.0/12
        (0xC000_0000, 24), // 192.0.0.0/24
        (0xC000_00AA, 31), // 192.0.0.170/31
        (0xC000_0200, 24), // 192.0.2.0/24
        (0xC0A8_0000, 16), // 192.168.0.0/16
        (0xC612_0000, 15), // 198.18.0.0/15
        (0xC633_6400, 24), // 198.51.100.0/24
        (0xCB00_7100, 24), // 203.0.113.0/24
        (0xF000_0000, 4),  // 240.0.0.0/4
        (0xFFFF_FFFF, 32), // 255.255.255.255/32
    ];
    const EXCEPTIONS: [(u32, u32); 2] = [(0xC000_0009, 32), (0xC000_000A, 32)]; // 192.0.0.9, 192.0.0.10
    PRIVATE.iter().any(|&(net, len)| in_v4(address, net, len))
        && !EXCEPTIONS.iter().any(|&(net, len)| in_v4(address, net, len))
}

/// `_IPv6Constants._private_networks`.
const V6_PRIVATE: [(u128, u32); 11] = [
    (0x0000_0000_0000_0000_0000_0000_0000_0001, 128), // ::1/128
    (0, 128),                                         // ::/128
    (0x0000_0000_0000_0000_0000_FFFF_0000_0000, 96),  // ::ffff:0:0/96
    (0x0064_FF9B_0001_0000_0000_0000_0000_0000, 48),  // 64:ff9b:1::/48
    (0x0100_0000_0000_0000_0000_0000_0000_0000, 64),  // 100::/64
    (0x2001_0000_0000_0000_0000_0000_0000_0000, 23),  // 2001::/23
    (0x2001_0DB8_0000_0000_0000_0000_0000_0000, 32),  // 2001:db8::/32
    (0x2002_0000_0000_0000_0000_0000_0000_0000, 16),  // 2002::/16
    (0x3FFF_0000_0000_0000_0000_0000_0000_0000, 20),  // 3fff::/20
    (0xFC00_0000_0000_0000_0000_0000_0000_0000, 7),   // fc00::/7
    (0xFE80_0000_0000_0000_0000_0000_0000_0000, 10),  // fe80::/10
];

/// `_IPv6Constants._private_networks_exceptions`.
const V6_PRIVATE_EXCEPTIONS: [(u128, u32); 6] = [
    (0x2001_0001_0000_0000_0000_0000_0000_0001, 128), // 2001:1::1/128
    (0x2001_0001_0000_0000_0000_0000_0000_0002, 128), // 2001:1::2/128
    (0x2001_0003_0000_0000_0000_0000_0000_0000, 32),  // 2001:3::/32
    (0x2001_0004_0112_0000_0000_0000_0000_0000, 48),  // 2001:4:112::/48
    (0x2001_0020_0000_0000_0000_0000_0000_0000, 28),  // 2001:20::/28
    (0x2001_0030_0000_0000_0000_0000_0000_0000, 28),  // 2001:30::/28
];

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
    fn classifies_global_addresses_like_python() {
        for (address, global) in [
            ("8.8.8.8", true),
            ("100.64.0.1", false),
            ("100.128.0.1", true),
            ("192.0.0.9", true),
            ("192.0.0.11", false),
            ("127.0.0.1", false),
            ("169.254.169.254", false),
            ("::1", false),
            ("::ffff:8.8.8.8", true),
            ("::ffff:10.0.0.1", false),
            ("2001:1::1", true),
            ("2001:1::3", false),
            ("2001:db8::1", false),
            ("2606:4700::1111", true),
            ("fe80::1%eth0", false),
            ("3fff::1", false),
            ("2001:4:112::1", true),
        ] {
            assert_eq!(ip_address(address).unwrap().is_global(), global, "{address}");
        }
    }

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
