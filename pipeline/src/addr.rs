//! Address parsing and the key space used by the interval sections.
//!
//! IPv4 keys are the 32-bit address. IPv6 keys are the upper 64 bits of the address, so IPv6 intervals have /64
//! granularity (see docs/ipdb-format.md). Keys are carried as u128 so that `end + 1` never overflows.

use std::net::IpAddr;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Family {
    V4,
    V6,
}

/// An inclusive range of keys in one family's key space.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyRange {
    pub family: Family,
    pub start: u128,
    pub end: u128,
}

pub fn parse_ip(text: &str) -> Option<(Family, u128)> {
    match text.trim().parse::<IpAddr>().ok()? {
        IpAddr::V4(v4) => Some((Family::V4, u32::from(v4) as u128)),
        IpAddr::V6(v6) => Some((Family::V6, u128::from(v6))),
    }
}

/// Key of a single address: the address itself for IPv4, its upper 64 bits for IPv6.
pub fn ip_key(text: &str) -> Option<(Family, u128)> {
    let (family, value) = parse_ip(text)?;
    Some((family, if family == Family::V6 { value >> 64 } else { value }))
}

/// Address range of a CIDR prefix, in full address bits (not keys).
pub fn cidr(text: &str) -> Option<(Family, u128, u128, u8)> {
    let (ip, len) = text.trim().split_once('/')?;
    let (family, value) = parse_ip(ip)?;
    let width: u32 = if family == Family::V4 { 32 } else { 128 };
    if len.is_empty() || len.len() > 3 || !len.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let len: u32 = len.parse().ok()?;
    if len > width {
        return None;
    }
    let host_bits = width - len;
    let mask: u128 = if host_bits == 128 { u128::MAX } else { (1u128 << host_bits) - 1 };
    let start = value & !mask;
    Some((family, start, start | mask, len as u8))
}

/// Converts a full-address range to the key space.
pub fn to_keys(family: Family, start: u128, end: u128) -> KeyRange {
    match family {
        Family::V4 => KeyRange { family, start, end },
        Family::V6 => KeyRange { family, start: start >> 64, end: end >> 64 },
    }
}

pub fn cidr_keys(text: &str) -> Option<KeyRange> {
    let (family, start, end, _) = cidr(text)?;
    Some(to_keys(family, start, end))
}

pub fn format_ip(family: Family, value: u128) -> String {
    match family {
        Family::V4 => std::net::Ipv4Addr::from(value as u32).to_string(),
        Family::V6 => std::net::Ipv6Addr::from(value).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_prefixes() {
        assert_eq!(cidr("10.1.2.3/8"), Some((Family::V4, 0x0a00_0000, 0x0aff_ffff, 8)));
        assert_eq!(cidr("0.0.0.0/0").map(|c| c.2), Some(0xffff_ffff));
        assert_eq!(cidr("::/0").map(|c| c.2), Some(u128::MAX));
        assert!(cidr("10.0.0.0/33").is_none());
        assert!(cidr("10.0.0.0/").is_none());
        let keys = cidr_keys("2001:db8::/32").unwrap();
        assert_eq!((keys.start, keys.end), (0x2001_0db8_0000_0000, 0x2001_0db8_ffff_ffff));
        let small = cidr_keys("2001:db8::1/128").unwrap();
        assert_eq!(small.start, small.end);
    }
}
