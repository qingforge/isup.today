//! Geolocation layer: city databases (DB-IP Lite, IP2Location LITE), IPinfo Lite countries and operator geofeeds
//! (RFC 8805), fused per interval by the rules in docs/ip-intelligence-plan.zh-CN.md (§10, P2 subset).
//!
//! Locations are interned per source, so millions of rows share a few hundred thousand points.

use crate::addr::{cidr, parse_ip, to_keys, Family, KeyRange};
use anyhow::Result;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::BufRead;

pub const SOURCES: [&str; 4] = ["geofeed", "dbip", "ip2location", "ipinfo"];
pub const FEED: usize = 0;
pub const DBIP: usize = 1;
pub const I2L: usize = 2;
pub const IPINFO: usize = 3;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Point {
    pub cc: String,
    pub region: String,
    pub city: String,
    /// Latitude and longitude in hundredths of a degree (about 1 km), when the source gives coordinates.
    pub lat: Option<i32>,
    pub lon: Option<i32>,
    /// Which operator feed this came from (geofeed points only).
    pub feed: Option<String>,
}

#[derive(Default)]
pub struct Points {
    pub list: Vec<Point>,
    ids: HashMap<Point, u32>,
}

impl Points {
    /// 1-based id; 0 means no point.
    pub fn intern(&mut self, p: Point) -> u32 {
        if let Some(&id) = self.ids.get(&p) {
            return id;
        }
        self.list.push(p.clone());
        let id = self.list.len() as u32;
        self.ids.insert(p, id);
        id
    }
    pub fn get(&self, id: u32) -> Option<&Point> {
        if id == 0 { None } else { self.list.get(id as usize - 1) }
    }
}

pub struct GeoClaim {
    pub keys: KeyRange,
    pub source: usize,
    pub point: u32,
}

#[derive(Default)]
pub struct GeoData {
    pub claims: Vec<GeoClaim>,
    pub points: [Points; 4],
    pub rows: [u64; 4],
}

/// One CSV line with quoted fields (no embedded newlines in these files).
pub fn csv_line(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, quoted) {
            ('"', true) if chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            ('"', _) => quoted = !quoted,
            (',', false) => out.push(std::mem::take(&mut field)),
            ('\r', _) => {}
            _ => field.push(c),
        }
    }
    out.push(field);
    out
}

fn country(code: &str) -> Option<String> {
    let c = code.trim().to_ascii_uppercase();
    (c.len() == 2 && c.bytes().all(|b| b.is_ascii_uppercase()) && c != "ZZ" && c != "XX" && c != "EU" && c != "AP").then_some(c)
}

fn coord(text: &str, limit: f64) -> Option<i32> {
    let v: f64 = text.trim().parse().ok()?;
    (v.is_finite() && v.abs() <= limit).then(|| (v * 100.0).round() as i32)
}

fn clean(text: &str) -> String {
    let t = text.trim();
    if t == "-" { String::new() } else { t.chars().take(80).collect() }
}

impl GeoData {
    fn push(&mut self, keys: KeyRange, source: usize, point: Point) {
        let id = self.points[source].intern(point);
        self.claims.push(GeoClaim { keys, source, point: id });
        self.rows[source] += 1;
    }

    /// DB-IP Lite City CSV: start,end,continent,country,region,city,latitude,longitude
    pub fn dbip(&mut self, reader: impl BufRead) -> Result<()> {
        for line in reader.lines() {
            let f = csv_line(&line?);
            if f.len() < 8 {
                continue;
            }
            let (Some((fa, a)), Some((fb, b))) = (parse_ip(&f[0]), parse_ip(&f[1])) else { continue };
            let Some(cc) = country(&f[3]) else { continue };
            if fa != fb || a > b {
                continue;
            }
            let lat = coord(&f[6], 90.0);
            let lon = coord(&f[7], 180.0);
            let point = Point { cc, region: clean(&f[4]), city: clean(&f[5]), lat, lon, feed: None };
            self.push(to_keys(fa, a, b), DBIP, point);
        }
        Ok(())
    }

    /// IP2Location LITE DB11 (IPv6 edition, which also carries IPv4 as ::ffff:0:0/96):
    /// "ip_from","ip_to","country_code","country_name","region_name","city_name","latitude","longitude","zip","time_zone"
    pub fn ip2location(&mut self, reader: impl BufRead) -> Result<()> {
        const MAPPED: u128 = 0xffff_0000_0000;
        for line in reader.lines() {
            let f = csv_line(&line?);
            if f.len() < 8 {
                continue;
            }
            let (Ok(a), Ok(b)) = (f[0].trim().parse::<u128>(), f[1].trim().parse::<u128>()) else { continue };
            let Some(cc) = country(&f[2]) else { continue };
            if a > b {
                continue;
            }
            let (family, a, b) = if a >= MAPPED && b <= MAPPED + 0xffff_ffff {
                (Family::V4, a - MAPPED, b - MAPPED)
            } else if b <= 0xffff_ffff && a <= b {
                // The IPv4 edition of the file numbers addresses as plain 32-bit integers.
                (Family::V4, a, b)
            } else {
                (Family::V6, a, b)
            };
            let point = Point { cc, region: clean(&f[4]), city: clean(&f[5]), lat: coord(&f[6], 90.0), lon: coord(&f[7], 180.0), feed: None };
            self.push(to_keys(family, a, b), I2L, point);
        }
        Ok(())
    }

    /// IPinfo Lite CSV with a header; uses the `network` (CIDR) and `country_code` columns.
    pub fn ipinfo(&mut self, reader: impl BufRead) -> Result<()> {
        let mut lines = reader.lines();
        let Some(header) = lines.next() else { return Ok(()) };
        let header = csv_line(&header?);
        let col = |name: &str| header.iter().position(|h| h.trim() == name);
        let (Some(net), Some(cc_col)) = (col("network"), col("country_code")) else {
            anyhow::bail!("IPinfo Lite CSV lacks network/country_code columns: {:?}", header);
        };
        for line in lines {
            let f = csv_line(&line?);
            let (Some(n), Some(c)) = (f.get(net), f.get(cc_col)) else { continue };
            let Some(cc) = country(c) else { continue };
            let Some((family, a, b, _)) = cidr(n).or_else(|| parse_ip(n).map(|(fa, v)| (fa, v, v, 0))) else { continue };
            self.push(to_keys(family, a, b), IPINFO, Point { cc, region: String::new(), city: String::new(), lat: None, lon: None, feed: None });
        }
        Ok(())
    }

    /// RFC 8805 geofeed: prefix,country,region,city,postal
    pub fn geofeed(&mut self, name: &str, reader: impl BufRead) -> Result<()> {
        for line in reader.lines() {
            let line = line?;
            let t = line.trim();
            if t.is_empty() || t.starts_with('#') {
                continue;
            }
            let f = csv_line(t);
            let Some((family, a, b, _)) = cidr(&f[0]) else { continue };
            let Some(cc) = f.get(1).and_then(|c| country(c)) else { continue };
            let point = Point {
                cc,
                region: f.get(2).map(|r| clean(r)).unwrap_or_default(),
                city: f.get(3).map(|r| clean(r)).unwrap_or_default(),
                lat: None,
                lon: None,
                feed: Some(name.to_owned()),
            };
            self.push(to_keys(family, a, b), FEED, point);
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Fusion

fn km(a: (i32, i32), b: (i32, i32)) -> f64 {
    let r = |v: i32| (v as f64 / 100.0).to_radians();
    let (la1, lo1, la2, lo2) = (r(a.0), r(a.1), r(b.0), r(b.1));
    let h = ((la2 - la1) / 2.0).sin().powi(2) + la1.cos() * la2.cos() * ((lo2 - lo1) / 2.0).sin().powi(2);
    6371.0 * 2.0 * h.sqrt().asin()
}

fn coords(p: &Point) -> Option<(i32, i32)> {
    Some((p.lat?, p.lon?))
}

fn same_name(a: &str, b: &str) -> bool {
    !a.is_empty() && a.eq_ignore_ascii_case(b)
}

/// Country votes: each database 2, registry 1. A country wins with at least 2 points (one database) and at least
/// twice the runner-up, so a single database outvotes the registry's legal address but two databases that disagree
/// produce no winner.
fn vote<'a>(votes: &[(&'a str, u32)]) -> Option<&'a str> {
    let mut tally: Vec<(&str, u32)> = Vec::new();
    for &(cc, w) in votes {
        match tally.iter_mut().find(|t| t.0 == cc) {
            Some(t) => t.1 += w,
            None => tally.push((cc, w)),
        }
    }
    tally.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
    let first = tally.first()?;
    let second = tally.get(1).map_or(0, |t| t.1);
    (first.1 >= 2 && first.1 >= second * 2).then_some(first.0)
}

fn round_radius(km: f64) -> u32 {
    let steps = [10, 25, 50, 100, 200, 500, 1000];
    steps.into_iter().find(|&s| km <= s as f64).unwrap_or(2000)
}

/// Fuses the claims covering one interval into the published geo value. `registry_cc` is the RIR delegation
/// country; `skip` is set for special-purpose addresses, which have no location.
pub fn fuse(points: [Option<&Point>; 4], registry_cc: Option<&str>, anycast: bool) -> Option<Value> {
    let [feed, dbip, i2l, ipinfo] = points;
    let sources = |list: &[(&str, bool)]| -> Vec<Value> { list.iter().filter(|(_, on)| *on).map(|(n, _)| json!(n)).collect() };
    if anycast {
        return Some(json!({"level": "anycast", "anycast": true, "confidence": 0.8, "rule": "anycast", "sources": ["cloud"]}));
    }
    // 1. Operator geofeed: the network says where the prefix is used.
    if let Some(f) = feed {
        let db_match = [dbip, i2l].into_iter().flatten().find(|p| p.cc == f.cc && same_name(&p.city, &f.city));
        let (lat, lon) = db_match.and_then(coords).map_or((None, None), |(a, b)| (Some(a), Some(b)));
        let level = if !f.city.is_empty() { "city" } else if !f.region.is_empty() { "region" } else { "country" };
        return Some(json!({
            "level": level, "cc": f.cc, "region": f.region, "city": f.city,
            "lat": lat.map(|v| v as f64 / 100.0), "lon": lon.map(|v| v as f64 / 100.0),
            "radiusKm": if level == "city" { 25 } else { 500 }, "confidence": 0.9, "rule": "geofeed",
            "sources": [format!("geofeed:{}", f.feed.as_deref().unwrap_or("operator"))],
        }));
    }
    // 2. Both city databases agree within 50 km.
    if let (Some(a), Some(b)) = (dbip, i2l) {
        if a.cc == b.cc && !a.city.is_empty() {
            if let (Some(pa), Some(pb)) = (coords(a), coords(b)) {
                let d = km(pa, pb);
                if d <= 50.0 {
                    let lat = (pa.0 + pb.0) as f64 / 200.0;
                    let lon = (pa.1 + pb.1) as f64 / 200.0;
                    return Some(json!({
                        "level": "city", "cc": a.cc, "region": a.region, "city": a.city,
                        "lat": (lat * 100.0).round() / 100.0, "lon": (lon * 100.0).round() / 100.0,
                        "radiusKm": round_radius(d.max(25.0)), "confidence": 0.75, "rule": "db-agree",
                        "sources": sources(&[("dbip", true), ("ip2location", true), ("ipinfo", ipinfo.map_or(false, |p| p.cc == a.cc))]),
                    }));
                }
            }
            if same_name(&a.region, &b.region) {
                return Some(json!({
                    "level": "region", "cc": a.cc, "region": a.region, "city": null, "lat": null, "lon": null,
                    "radiusKm": 200, "confidence": 0.6, "rule": "db-region", "sources": ["dbip", "ip2location"],
                }));
            }
        }
    }
    // 3. Country by weighted vote.
    let mut votes: Vec<(&str, u32)> = Vec::new();
    for (p, w) in [(dbip, 2), (i2l, 2), (ipinfo, 2)] {
        if let Some(p) = p {
            votes.push((p.cc.as_str(), w));
        }
    }
    if let Some(cc) = registry_cc {
        votes.push((cc, 1));
    }
    let winner = vote(&votes);
    if let Some(cc) = winner {
        // A single database city is kept when every other country signal agrees with it.
        let others_agree = votes.iter().all(|(c, _)| *c == cc);
        let single = [dbip, i2l].into_iter().flatten().filter(|p| p.cc == cc && !p.city.is_empty()).collect::<Vec<_>>();
        if others_agree && single.len() == 1 {
            let p = single[0];
            return Some(json!({
                "level": "city", "cc": cc, "region": p.region, "city": p.city,
                "lat": p.lat.map(|v| v as f64 / 100.0), "lon": p.lon.map(|v| v as f64 / 100.0),
                "radiusKm": 100, "confidence": 0.45, "rule": "db-single",
                "sources": sources(&[("dbip", dbip.is_some()), ("ip2location", i2l.is_some()), ("ipinfo", ipinfo.is_some()), ("registry", registry_cc.is_some())]),
            }));
        }
        return Some(json!({
            "level": "country", "cc": cc, "region": null, "city": null, "lat": null, "lon": null, "radiusKm": null,
            "confidence": 0.5, "rule": "country-vote",
            "sources": sources(&[("dbip", dbip.map_or(false, |p| p.cc == cc)), ("ip2location", i2l.map_or(false, |p| p.cc == cc)),
                ("ipinfo", ipinfo.map_or(false, |p| p.cc == cc)), ("registry", registry_cc == Some(cc))]),
        }));
    }
    // 4. Fall back to the registry country, flagged as a conflict when databases disagree.
    let cc = registry_cc?;
    Some(json!({
        "level": "country", "cc": cc, "region": null, "city": null, "lat": null, "lon": null, "radiusKm": null,
        "confidence": 0.3, "rule": "registry", "conflict": !votes.is_empty() && votes.iter().any(|(c, _)| *c != cc), "sources": ["registry"],
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(cc: &str, region: &str, city: &str, lat: f64, lon: f64) -> Point {
        Point { cc: cc.into(), region: region.into(), city: city.into(), lat: Some((lat * 100.0) as i32), lon: Some((lon * 100.0) as i32), feed: None }
    }

    #[test]
    fn parses_quoted_csv() {
        assert_eq!(csv_line(r#"1.0.0.0,1.0.0.255,OC,AU,Queensland,"South Brisbane",-27.4767,153.017"#)[5], "South Brisbane");
        assert_eq!(csv_line(r#""a,b","c""d""#), vec!["a,b", "c\"d"]);
    }

    #[test]
    fn ip2location_maps_ipv4() {
        let mut g = GeoData::default();
        let text = "\"281470698520576\",\"281470698520831\",\"US\",\"United States\",\"California\",\"Los Angeles\",\"34.05\",\"-118.24\",\"90001\",\"-07:00\"\n\
                    \"0\",\"281470681743359\",\"-\",\"-\",\"-\",\"-\",\"0\",\"0\",\"-\",\"-\"\n";
        g.ip2location(text.as_bytes()).unwrap();
        assert_eq!(g.claims.len(), 1);
        assert_eq!(g.claims[0].keys.family, Family::V4);
        assert_eq!(g.claims[0].keys.start, 0x0100_0000);
    }

    #[test]
    fn fusion_rules() {
        let a = p("DE", "Hesse", "Frankfurt am Main", 50.11, 8.68);
        let b = p("DE", "Hessen", "Frankfurt", 50.12, 8.70);
        let v = fuse([None, Some(&a), Some(&b), None], Some("DE"), false).unwrap();
        assert_eq!((v["rule"].as_str(), v["level"].as_str()), (Some("db-agree"), Some("city")));
        let far = p("DE", "Bavaria", "Munich", 48.14, 11.58);
        let v = fuse([None, Some(&a), Some(&far), None], Some("DE"), false).unwrap();
        assert_eq!(v["rule"], "country-vote");
        assert_eq!(v["cc"], "DE");
        let us = p("US", "", "", 0.0, 0.0);
        let v = fuse([None, Some(&a), Some(&us), Some(&us)], Some("NL"), false).unwrap();
        assert_eq!((v["rule"].as_str(), v["cc"].as_str()), (Some("country-vote"), Some("US")), "two sources outvote one");
        let v = fuse([None, Some(&a), Some(&us), Some(&p("NL", "", "", 0.0, 0.0))], Some("FR"), false).unwrap();
        assert_eq!(v["rule"], "registry");
        assert_eq!(v["conflict"], true);
        let mut feed = p("NL", "NL-NH", "Amsterdam", 0.0, 0.0);
        feed.feed = Some("digitalocean".into());
        let v = fuse([Some(&feed), Some(&a), None, None], Some("DE"), false).unwrap();
        assert_eq!((v["rule"].as_str(), v["city"].as_str()), (Some("geofeed"), Some("Amsterdam")));
        let v = fuse([None, Some(&a), None, Some(&p("DE", "", "", 0.0, 0.0))], Some("DE"), false).unwrap();
        assert_eq!(v["rule"], "db-single");
        assert!(fuse([None, None, None, None], None, false).is_none());
        assert_eq!(fuse([None, Some(&a), None, None], None, true).unwrap()["level"], "anycast");
    }
}
