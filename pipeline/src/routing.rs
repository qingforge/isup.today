//! Routing layer: aggregates full-table RIB dumps (MRT) into per-prefix origins, visibility and upstreams, checks
//! route origins against RPKI VRPs, and lays the prefixes out as a pre-order tree (parent, subtree end).
//!
//! Only per-prefix aggregates are kept in memory; individual routes are never stored.

use crate::addr::{format_ip, Family};
use anyhow::{Context, Result};
use bgpkit_parser::BgpkitParser;
use serde_json::Value;
use std::collections::HashMap;
use std::net::IpAddr;

pub const MAX_PEERS: usize = 512;
const WORDS: usize = MAX_PEERS / 64;
/// A peer counts as full-table when it announces at least this share of the largest peer's prefix count.
const FULL_TABLE_SHARE: f64 = 0.9;
/// A prefix is kept when at least this many full-table peers see it.
pub const MIN_FULL_PEERS: u32 = 2;
/// Below this share of full-table peers a prefix is flagged as partially visible.
pub const GLOBAL_SHARE: f64 = 0.3;
const MAX_UPSTREAMS: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Prefix {
    pub family: Family,
    pub start: u128,
    pub len: u8,
}

impl Prefix {
    pub fn end(&self) -> u128 {
        let width = if self.family == Family::V4 { 32 } else { 128 };
        let host = width - self.len as u32;
        if host == 128 { u128::MAX } else { self.start | ((1u128 << host) - 1) }
    }
    pub fn covers(&self, other: &Prefix) -> bool {
        self.family == other.family && self.len <= other.len && self.start <= other.start && other.end() <= self.end()
    }
    pub fn text(&self) -> String {
        format!("{}/{}", format_ip(self.family, self.start), self.len)
    }
}

#[derive(Clone, Default)]
pub struct Agg {
    seen: [u64; WORDS],
    /// (origin ASN, number of peers)
    pub origins: Vec<(u32, u32)>,
    /// (upstream of the origin, number of peers)
    pub upstreams: Vec<(u32, u32)>,
}

fn bump(list: &mut Vec<(u32, u32)>, asn: u32) {
    match list.iter_mut().find(|(a, _)| *a == asn) {
        Some(entry) => entry.1 += 1,
        None => list.push((asn, 1)),
    }
}

/// Private, reserved and AS_TRANS numbers never appear in a clean public path.
pub fn bogon_asn(asn: u32) -> bool {
    asn == 0 || asn == 23456 || (64496..=131071).contains(&asn) || asn >= 4_200_000_000
}

#[derive(Default)]
pub struct RibAgg {
    pub prefixes: HashMap<Prefix, Agg>,
    /// Prefixes announced per peer: (IPv4, IPv6).
    pub peers: Vec<(u64, u64)>,
    pub elements: u64,
}

fn prefix_of(net: &ipnet::IpNet) -> Prefix {
    match net.trunc() {
        ipnet::IpNet::V4(v4) => Prefix { family: Family::V4, start: u32::from(v4.network()) as u128, len: v4.prefix_len() },
        ipnet::IpNet::V6(v6) => Prefix { family: Family::V6, start: u128::from(v6.network()), len: v6.prefix_len() },
    }
}

/// Parses one RIB dump. Peers beyond MAX_PEERS are ignored.
pub fn parse_rib(path: &str) -> Result<RibAgg> {
    let parser = BgpkitParser::new(path).with_context(|| format!("opening RIB {path}"))?;
    let mut agg = RibAgg::default();
    let mut peer_ids: HashMap<(IpAddr, u32), usize> = HashMap::new();
    for elem in parser.into_elem_iter() {
        agg.elements += 1;
        let prefix = prefix_of(&elem.prefix.prefix);
        if prefix.len == 0 {
            continue;
        }
        let next = peer_ids.len();
        let peer = *peer_ids.entry((elem.peer_ip, elem.peer_asn.to_u32())).or_insert(next);
        if peer >= MAX_PEERS {
            continue;
        }
        if peer == agg.peers.len() {
            agg.peers.push((0, 0));
        }
        match prefix.family {
            Family::V4 => agg.peers[peer].0 += 1,
            Family::V6 => agg.peers[peer].1 += 1,
        }
        let entry = agg.prefixes.entry(prefix).or_default();
        entry.seen[peer / 64] |= 1 << (peer % 64);
        // Origins and upstreams only from clean AS_SEQUENCE paths (prepending removed).
        let Some(path) = elem.as_path.as_ref().and_then(|p| p.to_u32_vec_opt(true)) else { continue };
        if path.is_empty() || path.iter().any(|&a| bogon_asn(a)) {
            continue;
        }
        let origin = *path.last().unwrap();
        bump(&mut entry.origins, origin);
        if path.len() >= 2 {
            bump(&mut entry.upstreams, path[path.len() - 2]);
        }
    }
    Ok(agg)
}

/// Merges collector aggregates, renumbering each collector's peers after the previous ones.
pub fn merge(parts: Vec<RibAgg>) -> RibAgg {
    let mut out = RibAgg::default();
    for part in parts {
        let offset = out.peers.len();
        let room = MAX_PEERS.saturating_sub(offset);
        out.peers.extend(part.peers.iter().take(room));
        out.elements += part.elements;
        for (prefix, agg) in part.prefixes {
            let target = out.prefixes.entry(prefix).or_default();
            for (word, bits) in agg.seen.iter().enumerate() {
                let mut bits = *bits;
                while bits != 0 {
                    let peer = word * 64 + bits.trailing_zeros() as usize;
                    bits &= bits - 1;
                    let global = offset + peer;
                    if global < MAX_PEERS {
                        target.seen[global / 64] |= 1 << (global % 64);
                    }
                }
            }
            for (asn, n) in agg.origins {
                match target.origins.iter_mut().find(|(a, _)| *a == asn) {
                    Some(e) => e.1 += n,
                    None => target.origins.push((asn, n)),
                }
            }
            for (asn, n) in agg.upstreams {
                match target.upstreams.iter_mut().find(|(a, _)| *a == asn) {
                    Some(e) => e.1 += n,
                    None => target.upstreams.push((asn, n)),
                }
            }
        }
    }
    out
}

/// Full-table peer masks for IPv4 and IPv6.
pub fn full_table_peers(peers: &[(u64, u64)]) -> ([u64; WORDS], [u64; WORDS], u32, u32) {
    let max4 = peers.iter().map(|p| p.0).max().unwrap_or(0) as f64;
    let max6 = peers.iter().map(|p| p.1).max().unwrap_or(0) as f64;
    let (mut m4, mut m6) = ([0u64; WORDS], [0u64; WORDS]);
    let (mut n4, mut n6) = (0, 0);
    for (i, (v4, v6)) in peers.iter().enumerate() {
        if max4 > 0.0 && *v4 as f64 >= max4 * FULL_TABLE_SHARE {
            m4[i / 64] |= 1 << (i % 64);
            n4 += 1;
        }
        if max6 > 0.0 && *v6 as f64 >= max6 * FULL_TABLE_SHARE {
            m6[i / 64] |= 1 << (i % 64);
            n6 += 1;
        }
    }
    (m4, m6, n4, n6)
}

pub fn seen_by(agg: &Agg, mask: &[u64; WORDS]) -> u32 {
    agg.seen.iter().zip(mask).map(|(a, b)| (a & b).count_ones()).sum()
}

// ---------------------------------------------------------------------------------------------------------------
// RPKI route origin validation (RFC 6811) against rpki-client's VRP JSON.

#[derive(Default)]
pub struct Vrps {
    /// (family, prefix length, prefix start) -> [(asn, max length)]
    by_prefix: HashMap<(Family, u8, u128), Vec<(u32, u8)>>,
    pub count: usize,
    pub aspas: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rov {
    Valid,
    Invalid,
    NotFound,
}

impl Rov {
    pub fn as_str(self) -> &'static str {
        match self {
            Rov::Valid => "valid",
            Rov::Invalid => "invalid",
            Rov::NotFound => "not-found",
        }
    }
}

fn asn_value(value: &Value) -> Option<u32> {
    match value {
        Value::Number(n) => n.as_u64().and_then(|n| u32::try_from(n).ok()),
        Value::String(s) => s.trim_start_matches("AS").parse().ok(),
        _ => None,
    }
}

impl Vrps {
    pub fn from_json(data: &Value) -> Vrps {
        let mut vrps = Vrps::default();
        for roa in data["roas"].as_array().into_iter().flatten() {
            let (Some(prefix), Some(asn)) = (roa["prefix"].as_str(), asn_value(&roa["asn"])) else { continue };
            let Some((family, start, _, len)) = crate::addr::cidr(prefix) else { continue };
            let max = roa["maxLength"].as_u64().map(|m| m as u8).unwrap_or(len);
            vrps.by_prefix.entry((family, len, start)).or_default().push((asn, max));
            vrps.count += 1;
        }
        vrps.aspas = data["aspas"].as_array().map_or(0, |a| a.len());
        vrps
    }

    pub fn validate(&self, prefix: &Prefix, origin: u32) -> Rov {
        let width = if prefix.family == Family::V4 { 32u32 } else { 128 };
        let mut covered = false;
        for len in 0..=prefix.len {
            let host = width - len as u32;
            let start = if host >= 128 { 0 } else { (prefix.start >> host) << host };
            if let Some(list) = self.by_prefix.get(&(prefix.family, len, start)) {
                covered = true;
                if list.iter().any(|&(asn, max)| asn == origin && asn != 0 && prefix.len <= max) {
                    return Rov::Valid;
                }
            }
        }
        if covered { Rov::Invalid } else { Rov::NotFound }
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Pre-order prefix table.

pub const FLAG_MOAS: u8 = 1;
pub const FLAG_ROV_INVALID: u8 = 2;
pub const FLAG_OTHER_ORIGIN_SUBPREFIX: u8 = 4;
pub const FLAG_PARTIAL: u8 = 32;
pub const NO_PARENT: u32 = u32::MAX;

pub struct Route {
    pub prefix: Prefix,
    pub flags: u8,
    /// Share of full-table peers that see the prefix, in permille.
    pub visibility: u16,
    pub parent: u32,
    pub subtree_end: u32,
    /// (origin, peers, ROV) sorted by peers.
    pub origins: Vec<(u32, u32, Rov)>,
    pub upstreams: Vec<u32>,
}

/// Sorts by (family, start, length), which is a pre-order walk of each family's prefix tree, and links parents.
/// Returns the IPv4 and IPv6 tables.
pub fn route_tables(agg: RibAgg, vrps: &Vrps) -> (Vec<Route>, Vec<Route>, u32, u32) {
    let (m4, m6, n4, n6) = full_table_peers(&agg.peers);
    let mut routes: Vec<Route> = Vec::new();
    for (prefix, a) in agg.prefixes {
        let (mask, total) = if prefix.family == Family::V4 { (&m4, n4) } else { (&m6, n6) };
        let seen = seen_by(&a, mask);
        if total == 0 || seen < MIN_FULL_PEERS {
            continue;
        }
        let mut origins = a.origins.clone();
        origins.sort_by(|x, y| y.1.cmp(&x.1).then(x.0.cmp(&y.0)));
        let total_votes: u32 = origins.iter().map(|o| o.1).sum();
        // Drop stray origins seen by fewer than 2% of the votes (single-peer leaks and artefacts).
        origins.retain(|o| o.1 * 50 >= total_votes);
        origins.truncate(4);
        let mut upstreams = a.upstreams.clone();
        upstreams.sort_by(|x, y| y.1.cmp(&x.1).then(x.0.cmp(&y.0)));
        let visibility = ((seen as u64 * 1000) / total as u64).min(1000) as u16;
        let origins: Vec<(u32, u32, Rov)> = origins.into_iter().map(|(asn, n)| (asn, n, vrps.validate(&prefix, asn))).collect();
        let mut flags = 0;
        if origins.len() > 1 {
            flags |= FLAG_MOAS;
        }
        if origins.iter().any(|o| o.2 == Rov::Invalid) {
            flags |= FLAG_ROV_INVALID;
        }
        if (visibility as f64) < GLOBAL_SHARE * 1000.0 {
            flags |= FLAG_PARTIAL;
        }
        routes.push(Route {
            prefix,
            flags,
            visibility,
            parent: NO_PARENT,
            subtree_end: 0,
            origins,
            upstreams: upstreams.into_iter().take(MAX_UPSTREAMS).map(|u| u.0).collect(),
        });
    }
    routes.sort_by_key(|r| r.prefix);
    let split = routes.partition_point(|r| r.prefix.family == Family::V4);
    let v6 = routes.split_off(split);
    let mut v4 = routes;
    link(&mut v4);
    let mut v6 = v6;
    link(&mut v6);
    (v4, v6, n4, n6)
}

pub fn link(routes: &mut [Route]) {
    let mut stack: Vec<usize> = Vec::new();
    for i in 0..routes.len() {
        while let Some(&top) = stack.last() {
            if routes[top].prefix.covers(&routes[i].prefix) {
                break;
            }
            routes[top].subtree_end = (i - 1) as u32;
            stack.pop();
        }
        routes[i].parent = stack.last().map_or(NO_PARENT, |&p| p as u32);
        // A more specific announced by a different origin than its covering prefix is worth flagging.
        if let Some(&p) = stack.last() {
            let parent_origin = routes[p].origins.first().map(|o| o.0);
            let own = routes[i].origins.first().map(|o| o.0);
            if parent_origin.is_some() && own.is_some() && parent_origin != own {
                routes[i].flags |= FLAG_OTHER_ORIGIN_SUBPREFIX;
            }
        }
        stack.push(i);
    }
    let last = routes.len().saturating_sub(1) as u32;
    for top in stack {
        routes[top].subtree_end = last;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(text: &str) -> Prefix {
        let (family, start, _, len) = crate::addr::cidr(text).unwrap();
        Prefix { family, start, len }
    }

    #[test]
    fn rov_follows_rfc6811() {
        let data = serde_json::json!({"roas": [
            {"asn": 13335, "prefix": "1.1.1.0/24", "maxLength": 24},
            {"asn": "AS15169", "prefix": "8.8.8.0/22", "maxLength": 24},
            {"asn": 0, "prefix": "203.0.113.0/24", "maxLength": 32}
        ]});
        let v = Vrps::from_json(&data);
        assert_eq!(v.validate(&p("1.1.1.0/24"), 13335), Rov::Valid);
        assert_eq!(v.validate(&p("1.1.1.0/24"), 64500), Rov::Invalid);
        assert_eq!(v.validate(&p("8.8.8.0/24"), 15169), Rov::Valid);
        assert_eq!(v.validate(&p("8.8.8.0/25"), 15169), Rov::Invalid, "longer than maxLength");
        assert_eq!(v.validate(&p("9.9.9.0/24"), 19281), Rov::NotFound);
        assert_eq!(v.validate(&p("203.0.113.0/24"), 0), Rov::Invalid, "AS0 never validates");
    }

    #[test]
    fn tree_links_parents_and_subtrees() {
        let mk = |t: &str, asn: u32| Route {
            prefix: p(t), flags: 0, visibility: 1000, parent: 0, subtree_end: 0,
            origins: vec![(asn, 10, Rov::NotFound)], upstreams: vec![],
        };
        let mut routes = vec![mk("8.0.0.0/8", 1), mk("8.8.0.0/16", 1), mk("8.8.8.0/24", 2), mk("8.9.0.0/16", 1), mk("9.0.0.0/8", 3)];
        link(&mut routes);
        let parents: Vec<u32> = routes.iter().map(|r| r.parent).collect();
        assert_eq!(parents, vec![NO_PARENT, 0, 1, 0, NO_PARENT]);
        let ends: Vec<u32> = routes.iter().map(|r| r.subtree_end).collect();
        assert_eq!(ends, vec![3, 2, 2, 3, 4]);
        assert_eq!(routes[2].flags & FLAG_OTHER_ORIGIN_SUBPREFIX, FLAG_OTHER_ORIGIN_SUBPREFIX);
        assert_eq!(routes[3].flags & FLAG_OTHER_ORIGIN_SUBPREFIX, 0);
    }

    #[test]
    fn bogon_asns() {
        assert!(bogon_asn(0) && bogon_asn(23456) && bogon_asn(65000) && bogon_asn(4_200_000_001));
        assert!(!bogon_asn(13335) && !bogon_asn(396982));
    }
}
