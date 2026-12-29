//! Builder for the isup.today IP database. The file format is defined in format.rs.

pub mod addr;
pub mod format;
pub mod geo;
pub mod overlay;
pub mod routing;
pub mod whois;
pub mod sources;

use addr::{format_ip, to_keys, Family};
use anyhow::Result;
use format::{
    dict_section, fixed_section, interval_rows, DictBuilder, Inputs, Reader, Section, KEY_U32, KEY_U64, SEC_ASN,
    SEC_DASN, SEC_DATTR, SEC_DGEO, SEC_DORIG, SEC_DREG, SEC_DUPS, SEC_IV4, SEC_IV6, SEC_R4, SEC_R6,
};
use overlay::{Claim, Interval, ADJUST, ATTR, GEO, GEO_SOURCE, NONE_ROUTE, REG, ROUTE};
use routing::{Route, FLAG_MOAS, FLAG_OTHER_ORIGIN_SUBPREFIX, FLAG_PARTIAL, FLAG_ROV_INVALID, NO_PARENT};
use serde_json::{json, Value};
use sources::RawClaim;
use std::collections::{BTreeMap, HashMap};

pub const R4_LEN: usize = 24;
pub const R6_LEN: usize = 36;

/// Claims grouped by the layer they feed.
#[derive(Default)]
pub struct Claims {
    pub registry: Vec<RawClaim>,
    pub attributes: Vec<RawClaim>,
}

/// Per-ASN facts gathered from the registries, PeeringDB and the ASN classification snapshot.
#[derive(Default)]
pub struct AsnData {
    /// (first ASN, count, {rir, cc, date})
    pub delegated: Vec<(u32, u32, Value)>,
    /// ASN -> (as-name, organisation name, first descr)
    pub names: HashMap<u32, (String, Option<String>, Option<String>)>,
    /// ASN -> (network name, info type)
    pub peeringdb: HashMap<u32, (String, Option<String>)>,
    /// ASN -> "hosting" | "isp"
    pub classes: HashMap<u32, &'static str>,
}

impl AsnData {
    /// (as-name, organisation). The organisation is the registry's org-name, else the PeeringDB network name, else
    /// the aut-num's first descr line (free text, sometimes an address, hence last).
    pub fn name(&self, asn: u32) -> (Option<String>, Option<String>) {
        let registry = self.names.get(&asn);
        let pdb = self.peeringdb.get(&asn);
        let name = registry.map(|r| r.0.clone());
        let org = registry
            .and_then(|r| r.1.clone())
            .or_else(|| pdb.map(|p| p.0.clone()))
            .or_else(|| registry.and_then(|r| r.2.clone()));
        (name, org)
    }
}

#[derive(Default)]
pub struct Routing {
    pub v4: Vec<Route>,
    pub v6: Vec<Route>,
}

pub struct Assembled {
    pub inputs: Inputs,
    pub stats: Value,
    /// One measurable entry per provisional whois geofeed host, for the background sampling queue.
    pub samples: Vec<Value>,
}

/// The address to measure for an interval: its first address, or .1 / ::1 when that is the network address.
fn sample_target(v6: bool, start: u128) -> (String, String) {
    if v6 {
        let addr = (start << 64) | 1;
        let net = start >> 16 << 16; // the /48 holding this /64
        (addr::format_ip(Family::V6, addr), format!("{}/48", addr::format_ip(Family::V6, net << 64)))
    } else {
        let addr = if start & 0xff == 0 { start | 1 } else { start };
        (addr::format_ip(Family::V4, addr), format!("{}/24", addr::format_ip(Family::V4, start & !0xff)))
    }
}

fn intern_layer(list: Vec<RawClaim>, layer: usize, dict: &mut DictBuilder, v4: &mut Vec<Claim>, v6: &mut Vec<Claim>) -> Result<()> {
    for raw in list {
        let value = dict.intern(&raw.value.to_string())?;
        let claim = Claim { start: raw.keys.start as u64, end: raw.keys.end as u64, layer: layer as u8, priority: raw.priority, value };
        match raw.keys.family {
            Family::V4 => v4.push(claim),
            Family::V6 => v6.push(claim),
        }
    }
    Ok(())
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

fn route_row(route: &Route, orig: u32, ups: u32) -> (u64, Vec<u8>) {
    let mut b = Vec::with_capacity(R6_LEN);
    match route.prefix.family {
        Family::V4 => b.extend_from_slice(&(route.prefix.start as u32).to_le_bytes()),
        Family::V6 => {
            b.extend_from_slice(&((route.prefix.start >> 64) as u64).to_le_bytes());
            b.extend_from_slice(&(route.prefix.start as u64).to_le_bytes());
        }
    }
    b.push(route.prefix.len);
    b.push(route.flags);
    b.extend_from_slice(&route.visibility.to_le_bytes());
    for v in [route.parent, route.subtree_end, orig, ups] {
        b.extend_from_slice(&v.to_le_bytes());
    }
    let key = if route.prefix.family == Family::V4 { route.prefix.start as u64 } else { (route.prefix.start >> 64) as u64 };
    (key, b)
}

/// Replaces the geo source layers by the fused geo id and merges neighbours that became identical.
#[allow(clippy::too_many_arguments)]
fn fuse_geo(intervals: Vec<Interval>, geo: &geo::GeoData, adjusts: &[geo::Adjust], reg_cc: &HashMap<u32, (Option<String>, bool)>,
    anycast_attr: &std::collections::HashSet<u32>, cloud_attr: &HashMap<u32, geo::CloudSite>, routes: &[Route], dict: &mut DictBuilder,
    cache: &mut HashMap<([u32; 8], Option<(&'static str, &'static str)>), u32>, levels: &mut BTreeMap<String, u64>, v6: bool,
    samples: &mut BTreeMap<String, Value>) -> Result<Vec<Interval>> {
    let mut out: Vec<Interval> = Vec::with_capacity(intervals.len() / 2);
    for interval in intervals {
        let ids = interval.ids;
        let src = [ids[GEO_SOURCE], ids[GEO_SOURCE + 1], ids[GEO_SOURCE + 2], ids[GEO_SOURCE + 3], ids[GEO_SOURCE + 4]];
        let anycast = anycast_attr.contains(&ids[ATTR]);
        // NONE_ROUTE is past the end of the table, so an unrouted interval has no origin.
        let office = routes.get(ids[ROUTE] as usize).and_then(|r| r.origins.first()).and_then(|o| geo::head_office(o.0));
        let key = ([src[0], src[1], src[2], src[3], src[4], ids[REG], ids[ATTR], ids[ADJUST]], office);
        let geo_id = match cache.get(&key) {
            Some(&id) => id,
            None => {
                // Special-purpose addresses (private, documentation, …) have no location.
                let (cc, special) = reg_cc.get(&ids[REG]).map_or((None, false), |(c, s)| (c.as_deref(), *s));
                let mut points = [0, 1, 2, 3, 4].map(|i| geo.points[i].get(src[i]));
                if let Some(office) = office {
                    points = geo::without_head_office(points, office);
                }
                let adjust = ids[ADJUST].checked_sub(1).and_then(|i| adjusts.get(i as usize));
                let value = if special { None } else { geo::adjusted(geo::fuse(points, cc, anycast, cloud_attr.get(&ids[ATTR])), adjust) };
                // A provisional whois feed that produced a located city: a sampling candidate for its host.
                if let (Some(v), Some(feed)) = (&value, points[0]) {
                    if feed.provisional && v["rule"] == "geofeed" && v["lat"].is_number() {
                        let host = feed.feed.clone().unwrap_or_default();
                        if !geo.recently_checked.contains(&host) && !samples.contains_key(&host) {
                            let (ip, network) = sample_target(v6, interval.start);
                            samples.insert(host.clone(), json!({"feed": host, "ip": ip, "network": network,
                                "claim": {"cc": v["cc"], "city": v["city"], "lat": v["lat"], "lon": v["lon"]}}));
                        }
                    }
                }
                let id = match value {
                    Some(v) => {
                        *levels.entry(format!("{}:{}", v["level"].as_str().unwrap_or(""), v["rule"].as_str().unwrap_or(""))).or_default() += 1;
                        dict.intern(&v.to_string())?
                    }
                    None => 0,
                };
                cache.insert(key, id);
                id
            }
        };
        let mut merged = [0u32; overlay::LAYERS];
        merged[REG] = ids[REG];
        merged[GEO] = geo_id;
        merged[ATTR] = ids[ATTR];
        merged[ROUTE] = ids[ROUTE];
        match out.last() {
            Some(last) if last.ids == merged => {}
            _ => out.push(Interval { start: interval.start, ids: merged }),
        }
    }
    Ok(out)
}

pub fn assemble(claims: Claims, routing: Routing, geo_data: geo::GeoData, asns: &AsnData, open_data: bool, created_unix: u32, block: usize) -> Result<Assembled> {
    let mut reg = DictBuilder::new(block);
    let mut geo = DictBuilder::new(block);
    let mut attr = DictBuilder::new(block);
    let mut orig = DictBuilder::new(block);
    let mut ups = DictBuilder::new(block);
    let mut dasn = DictBuilder::new(block);
    let (mut v4, mut v6) = (Vec::new(), Vec::new());
    // Registry country per registry id (None for special-purpose ranges), and the attribute ids of anycast ranges.
    let mut reg_cc: HashMap<u32, (Option<String>, bool)> = HashMap::new();
    for raw in &claims.registry {
        let id = reg.intern(&raw.value.to_string())?;
        reg_cc.insert(id, (raw.value["cc"].as_str().map(str::to_owned), raw.value["special"].is_string()));
    }
    let mut anycast_attr = std::collections::HashSet::new();
    let mut cloud_attr = HashMap::new();
    for raw in &claims.attributes {
        let cloud = &raw.value["cloud"];
        if cloud["anycast"].as_bool() == Some(true) {
            anycast_attr.insert(attr.intern(&raw.value.to_string())?);
        } else if let (Some(provider), Some(region)) = (cloud["provider"].as_str(), cloud["region"].as_str()) {
            if let Some(site) = geo_data.cloud_regions.get(&(provider.to_owned(), region.to_owned())) {
                cloud_attr.insert(attr.intern(&raw.value.to_string())?, site.clone());
            }
        }
    }
    intern_layer(claims.registry, REG, &mut reg, &mut v4, &mut v6)?;
    intern_layer(claims.attributes, ATTR, &mut attr, &mut v4, &mut v6)?;
    let geo_rows = geo_data.rows;
    let adjust_count = geo_data.adjustments.len();
    let adjusts: Vec<geo::Adjust> = geo_data.adjustments.iter().map(|(_, a)| a.clone()).collect();
    for (i, (keys, adjust)) in geo_data.adjustments.iter().enumerate() {
        let claim = Claim { start: keys.start as u64, end: keys.end as u64, layer: ADJUST as u8, priority: adjust.priority(), value: i as u32 + 1 };
        match keys.family {
            Family::V4 => v4.push(claim),
            Family::V6 => v6.push(claim),
        }
    }
    for c in &geo_data.claims {
        let claim = Claim { start: c.keys.start as u64, end: c.keys.end as u64, layer: (GEO_SOURCE + c.source) as u8, priority: 1, value: c.point };
        match c.keys.family {
            Family::V4 => v4.push(claim),
            Family::V6 => v6.push(claim),
        }
    }

    // Routes: one record each, plus a route-layer claim so the interval index points at the most specific route.
    let mut originated: HashMap<u32, (u32, u32)> = HashMap::new();
    let mut upstream_scores: HashMap<u32, HashMap<u32, u32>> = HashMap::new();
    let mut route_rows: [Vec<(u64, Vec<u8>)>; 2] = [Vec::new(), Vec::new()];
    let (mut rov_counts, mut flagged) = (BTreeMap::<&str, u64>::new(), BTreeMap::<&str, u64>::new());
    for (family_index, routes) in [&routing.v4, &routing.v6].into_iter().enumerate() {
        for (index, route) in routes.iter().enumerate() {
            let total: u32 = route.origins.iter().map(|o| o.1).sum();
            let origins: Vec<Value> = route
                .origins
                .iter()
                .map(|&(asn, peers, rov)| {
                    let (name, org) = asns.name(asn);
                    let mut entry = json!({"asn": asn, "name": name, "org": org, "type": asns.classes.get(&asn), "rov": rov.as_str()});
                    if route.origins.len() > 1 {
                        entry["share"] = json!(round2(peers as f64 / total.max(1) as f64));
                    }
                    entry
                })
                .collect();
            for &(asn, _, rov) in &route.origins {
                *rov_counts.entry(rov.as_str()).or_default() += 1;
                let counts = originated.entry(asn).or_default();
                if family_index == 0 { counts.0 += 1 } else { counts.1 += 1 }
            }
            if let Some(&(primary, _, _)) = route.origins.first() {
                let scores = upstream_scores.entry(primary).or_default();
                for (rank, &up) in route.upstreams.iter().enumerate() {
                    if up != primary {
                        *scores.entry(up).or_default() += (8 - rank.min(7)) as u32;
                    }
                }
            }
            for (flag, name) in [(FLAG_MOAS, "moas"), (FLAG_ROV_INVALID, "rovInvalid"), (FLAG_OTHER_ORIGIN_SUBPREFIX, "otherOriginSubprefix"), (FLAG_PARTIAL, "partial")] {
                if route.flags & flag != 0 {
                    *flagged.entry(name).or_default() += 1;
                }
            }
            let orig_id = orig.intern(&Value::Array(origins).to_string())?;
            let ups_id = if route.upstreams.is_empty() { 0 } else { ups.intern(&json!(route.upstreams).to_string())? };
            route_rows[family_index].push(route_row(route, orig_id, ups_id));
            let keys = to_keys(route.prefix.family, route.prefix.start, route.prefix.end());
            let claim = Claim { start: keys.start as u64, end: keys.end as u64, layer: ROUTE as u8, priority: 1, value: index as u32 };
            if family_index == 0 { v4.push(claim) } else { v6.push(claim) }
        }
    }

    // ASN table: every delegated ASN plus any ASN seen originating routes.
    let mut asn_base: BTreeMap<u32, Value> = BTreeMap::new();
    for (start, count, value) in &asns.delegated {
        for asn in *start..start.saturating_add(*count) {
            asn_base.entry(asn).or_insert_with(|| value.clone());
        }
    }
    for asn in originated.keys() {
        asn_base.entry(*asn).or_insert_with(|| json!({"rir": null, "cc": null, "date": null}));
    }
    let mut asn_rows = Vec::with_capacity(asn_base.len());
    let mut named = 0u64;
    for (asn, base) in asn_base {
        let (name, org) = asns.name(asn);
        if name.is_some() || org.is_some() {
            named += 1;
        }
        let (p4, p6) = originated.get(&asn).copied().unwrap_or((0, 0));
        let mut top: Vec<(u32, u32)> =
            upstream_scores.get(&asn).map(|m| m.iter().map(|(a, s)| (*a, *s)).collect()).unwrap_or_default();
        top.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        let upstreams: Vec<Value> = top
            .iter()
            .take(8)
            .map(|&(up, _)| {
                let (n, o) = asns.name(up);
                json!({"asn": up, "name": n, "org": o})
            })
            .collect();
        let entry = json!({
            "asn": asn, "name": name, "org": org, "rir": base["rir"], "cc": base["cc"], "date": base["date"],
            "type": asns.classes.get(&asn), "peeringdb": asns.peeringdb.get(&asn).and_then(|p| p.1.clone()),
            "prefixes": {"v4": p4, "v6": p6}, "upstreams": upstreams,
        });
        let id = dasn.intern(&entry.to_string())?;
        let mut bytes = Vec::with_capacity(8);
        bytes.extend_from_slice(&asn.to_le_bytes());
        bytes.extend_from_slice(&id.to_le_bytes());
        asn_rows.push((asn as u64, bytes));
    }

    let (mut cache, mut levels, mut samples) = (HashMap::new(), BTreeMap::new(), BTreeMap::new());
    let iv4 = fuse_geo(overlay::flatten(&v4), &geo_data, &adjusts, &reg_cc, &anycast_attr, &cloud_attr, &routing.v4, &mut geo, &mut cache, &mut levels, false, &mut samples)?;
    drop(v4);
    let iv6 = fuse_geo(overlay::flatten(&v6), &geo_data, &adjusts, &reg_cc, &anycast_attr, &cloud_attr, &routing.v6, &mut geo, &mut cache, &mut levels, true, &mut samples)?;
    drop(v6);
    let stats = json!({
        "layers": ["registry", "attributes", "routing", "geo"],
        "geoRows": {"geofeed": geo_rows[0], "dbip": geo_rows[1], "ip2location": geo_rows[2], "ipinfo": geo_rows[3], "cnNetname": geo_rows[4]},
        "geoEntries": geo.len(), "geoRules": levels, "geoAdjustments": adjust_count,
        "v4Intervals": iv4.len(), "v6Intervals": iv6.len(),
        "registryEntries": reg.len(), "attributeEntries": attr.len(),
        "v4Routes": routing.v4.len(), "v6Routes": routing.v6.len(),
        "originSets": orig.len(), "upstreamSets": ups.len(),
        "asns": asn_rows.len(), "namedAsns": named,
        "rov": rov_counts, "routeFlags": flagged,
    });
    let [r4, r6] = route_rows;
    let sections: Vec<Section> = vec![
        fixed_section(SEC_IV4, KEY_U32, format::iv_record_len(Family::V4), interval_rows(Family::V4, &iv4), block),
        fixed_section(SEC_IV6, KEY_U64, format::iv_record_len(Family::V6), interval_rows(Family::V6, &iv6), block),
        fixed_section(SEC_R4, KEY_U32, R4_LEN, r4, block),
        fixed_section(SEC_R6, KEY_U64, R6_LEN, r6, block),
        dict_section(SEC_DORIG, orig),
        dict_section(SEC_DUPS, ups),
        dict_section(SEC_DREG, reg),
        dict_section(SEC_DGEO, geo),
        dict_section(SEC_DATTR, attr),
        fixed_section(SEC_ASN, KEY_U32, 8, asn_rows, block),
        dict_section(SEC_DASN, dasn),
    ];
    // At most 60 new samples a day (about 300 Globalping tests at 5 probes each, spread over the day by the cron).
    let samples: Vec<Value> = samples.into_values().take(60).collect();
    Ok(Assembled { inputs: Inputs { sections, open_data, created_unix }, stats, samples })
}

// ---------------------------------------------------------------------------------------------------------------
// Reading (CLI, verify, fixture expectations). The JS reader in worker/ipdb-format.mjs returns the same shapes.

fn u32_at(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}

struct RouteRecord {
    prefix: String,
    flags: u8,
    visibility: u16,
    parent: u32,
    orig: u32,
    ups: u32,
}

fn route_record(reader: &Reader, family: Family, index: u32) -> Result<Option<RouteRecord>> {
    let section = if family == Family::V4 { SEC_R4 } else { SEC_R6 };
    let Some(b) = reader.record(section, index)? else { return Ok(None) };
    let (start, o) = match family {
        Family::V4 => (u32_at(&b, 0) as u128, 4),
        Family::V6 => {
            let hi = u64::from_le_bytes(b[0..8].try_into().unwrap()) as u128;
            let lo = u64::from_le_bytes(b[8..16].try_into().unwrap()) as u128;
            ((hi << 64) | lo, 16)
        }
    };
    Ok(Some(RouteRecord {
        prefix: format!("{}/{}", format_ip(family, start), b[o]),
        flags: b[o + 1],
        visibility: u16::from_le_bytes([b[o + 2], b[o + 3]]),
        parent: u32_at(&b, o + 4),
        orig: u32_at(&b, o + 12),
        ups: u32_at(&b, o + 16),
    }))
}

pub fn routing_json(reader: &Reader, family: Family, index: u32) -> Result<Value> {
    let Some(r) = route_record(reader, family, index)? else { return Ok(Value::Null) };
    let parent = if r.parent == NO_PARENT { Value::Null } else { json!(route_record(reader, family, r.parent)?.map(|p| p.prefix)) };
    Ok(json!({
        "prefix": r.prefix,
        "origins": reader.dict(SEC_DORIG, r.orig)?.unwrap_or(json!([])),
        "upstreams": reader.dict(SEC_DUPS, r.ups)?.unwrap_or(json!([])),
        "visibility": r.visibility as f64 / 1000.0,
        "moas": r.flags & FLAG_MOAS != 0,
        "rovInvalid": r.flags & FLAG_ROV_INVALID != 0,
        "otherOriginSubprefix": r.flags & FLAG_OTHER_ORIGIN_SUBPREFIX != 0,
        "partial": r.flags & FLAG_PARTIAL != 0,
        "parent": parent,
    }))
}

/// The lookup result shape shared with the Worker (`worker/ipdb-format.mjs`) and the fixture expectations.
pub fn lookup_json(reader: &Reader, ip: &str) -> Result<Value> {
    let Some((family, key)) = addr::ip_key(ip) else { anyhow::bail!("not an IP address: {ip}") };
    let Some(hit) = reader.lookup(family, key)? else {
        return Ok(json!({"ip": ip, "registry": null, "geo": null, "network": null, "routing": null}));
    };
    Ok(json!({
        "ip": ip,
        "registry": reader.dict(SEC_DREG, hit.ids[REG])?,
        "geo": reader.dict(SEC_DGEO, hit.ids[overlay::GEO])?,
        "network": reader.dict(SEC_DATTR, hit.ids[ATTR])?,
        "routing": if hit.ids[ROUTE] == NONE_ROUTE { Value::Null } else { routing_json(reader, family, hit.ids[ROUTE])? },
    }))
}

pub fn asn_json(reader: &Reader, asn: u32) -> Result<Value> {
    let Some(section) = reader.section(SEC_ASN) else { return Ok(Value::Null) };
    let (mut lo, mut hi) = (0u32, section.record_count as u32);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        let rec = reader.record(SEC_ASN, mid)?.unwrap();
        match u32_at(&rec, 0).cmp(&asn) {
            std::cmp::Ordering::Less => lo = mid + 1,
            std::cmp::Ordering::Greater => hi = mid,
            std::cmp::Ordering::Equal => return Ok(reader.dict(SEC_DASN, u32_at(&rec, 4))?.unwrap_or(Value::Null)),
        }
    }
    Ok(Value::Null)
}

/// Reads a dotted path such as "routing.origins.0.asn" from a lookup result.
pub fn path<'a>(value: &'a Value, dotted: &str) -> &'a Value {
    dotted.split('.').fold(value, |v, key| match (v, key.parse::<usize>()) {
        (Value::Array(items), Ok(i)) => items.get(i).unwrap_or(&Value::Null),
        _ => &v[key],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::addr::cidr;
    use crate::geo::{GeoClaim, Point, DBIP, I2L, IPINFO};
    use crate::routing::Rov;

    fn claim(prefix: &str, value: Value) -> RawClaim {
        let (family, start, end, _) = cidr(prefix).unwrap();
        RawClaim { keys: to_keys(family, start, end), priority: 1, value }
    }

    // The same claims of both databases, for the networks whose head office they repeat, for a neighbour that may well be in
    // that city, and for ranges whose provider says where they are: in one of its regions, or everywhere.
    #[test]
    fn a_city_is_published_only_where_it_can_be_one() {
        let claims = Claims {
            registry: ["142.250.0.0/15", "198.18.0.0/15", "75.2.0.0/17", "34.104.8.0/24", "34.80.0.0/15"]
                .map(|p| claim(p, json!({"rir": "arin", "cc": "US"}))).into(),
            attributes: vec![
                claim("75.2.0.0/17", json!({"cloud": {"provider": "AWS", "region": "GLOBAL", "services": ["GLOBALACCELERATOR"], "anycast": true}})),
                claim("34.80.0.0/15", json!({"cloud": {"provider": "Google Cloud", "region": "asia-east1", "services": ["Google Cloud"]}})),
            ],
        };
        let mut data = geo::GeoData::default();
        let taiwan = geo::CloudSite { city: "Changhua".into(), cc: "TW".into(), lat: 24.08, lon: 120.54 };
        data.cloud_regions.insert(("Google Cloud".into(), "asia-east1".into()), taiwan);
        for source in [DBIP, I2L, IPINFO] {
            let city = if source == IPINFO { "" } else { "Mountain View" };
            let at = |v: i32| (source != IPINFO).then_some(v);
            let point = data.points[source].intern(Point { cc: "US".into(), region: "".into(), city: city.into(), lat: at(3740), lon: at(-12208), feed: None, provisional: false });
            data.claims.extend(claims.registry.iter().map(|c| GeoClaim { keys: c.keys, source, point }));
        }
        let route = |prefix: &str, asn: u32| {
            let (family, start, _, len) = cidr(prefix).unwrap();
            Route { prefix: routing::Prefix { family, start, len }, flags: 0, visibility: 1000, parent: NO_PARENT, subtree_end: 0, origins: vec![(asn, 9, Rov::Valid)], upstreams: vec![] }
        };
        let v4 = [("34.80.0.0/15", 396982), ("34.104.8.0/24", 396982), ("75.2.0.0/17", 16509), ("142.250.0.0/15", 15169), ("198.18.0.0/15", 64500)];
        let routing = Routing { v4: v4.map(|(prefix, asn)| route(prefix, asn)).into(), v6: vec![] };
        let built = format::write(assemble(claims, routing, data, &AsnData::default(), true, 0, 4096).unwrap().inputs).unwrap();
        let reader = Reader::open(&built.bytes).unwrap();
        let geo = |ip: &str| lookup_json(&reader, ip).unwrap()["geo"].clone();
        for ip in ["142.251.153.119", "34.104.8.1"] {
            let google = geo(ip);
            assert_eq!((google["rule"].as_str(), google["cc"].as_str(), google["city"].is_null()), (Some("registry"), Some("US"), true), "{ip}");
        }
        assert_eq!((geo("34.80.0.1")["rule"].as_str(), geo("34.80.0.1")["city"].as_str()), (Some("cloud-region"), Some("Changhua")));
        assert_eq!((geo("198.18.0.1")["rule"].as_str(), geo("198.18.0.1")["city"].as_str()), (Some("db-agree"), Some("Mountain View")));
        assert_eq!((geo("75.2.60.5")["level"].as_str(), geo("75.2.60.5")["city"].is_null()), (Some("anycast"), true));
    }
}
