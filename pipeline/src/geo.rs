//! Geolocation layer: city databases (DB-IP Lite, IP2Location LITE), IPinfo Lite countries and operator geofeeds
//! (RFC 8805), fused per interval by the rules below.
//!
//! Locations are interned per source, so millions of rows share a few hundred thousand points.

use crate::addr::{cidr, parse_ip, to_keys, Family, KeyRange};
use anyhow::Result;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::BufRead;

pub const SOURCES: [&str; 5] = ["geofeed", "dbip", "ip2location", "ipinfo", "cn-netname"];
pub const FEED: usize = 0;
pub const DBIP: usize = 1;
pub const I2L: usize = 2;
pub const IPINFO: usize = 3;
pub const CNPROV: usize = 4;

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
    /// A whois-discovered geofeed without enough measured reputation yet (see `fuse`).
    pub provisional: bool,
}

/// A cloud provider region's metro location (pipeline/data/cloud-regions.json).
#[derive(Clone, Debug)]
pub struct CloudSite {
    pub city: String,
    pub cc: String,
    pub lat: f64,
    pub lon: f64,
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
    pub points: [Points; 5],
    pub rows: [u64; 5],
    /// (provider, region) -> metro location, for the providers' published regional ranges.
    pub cloud_regions: HashMap<(String, String), CloudSite>,
    /// Feed hosts measured in the last 30 days, which are not queued for sampling again.
    pub recently_checked: std::collections::HashSet<String>,
    /// Overrides, measured checks and visitor reports, by network.
    pub adjustments: Vec<(KeyRange, Adjust)>,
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
            let point = Point { cc, region: clean(&f[4]), city: clean(&f[5]), lat, lon, feed: None, provisional: false };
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
            let point = Point { cc, region: clean(&f[4]), city: clean(&f[5]), lat: coord(&f[6], 90.0), lon: coord(&f[7], 180.0), feed: None, provisional: false };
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
            self.push(to_keys(family, a, b), IPINFO, Point { cc, region: String::new(), city: String::new(), lat: None, lon: None, feed: None, provisional: false });
        }
        Ok(())
    }

    /// RFC 8805 geofeed published directly by an operator: prefix,country,region,city,postal
    pub fn geofeed(&mut self, name: &str, reader: impl BufRead) -> Result<()> {
        self.geofeed_scoped(name, reader, None, false).map(|_| ())
    }

    /// A geofeed found through whois. Entries are kept only inside the ranges whose objects reference the feed
    /// (RFC 9092 §5), so a feed cannot claim other networks' addresses. `scope` must be sorted and merged.
    pub fn geofeed_scoped(&mut self, name: &str, reader: impl BufRead, scope: Option<&[(Family, u128, u128)]>, provisional: bool) -> Result<u64> {
        let mut kept = 0;
        for line in reader.lines().take(2_000_000) {
            let Ok(line) = line else { break };
            let t = line.trim();
            if t.is_empty() || t.starts_with('#') {
                continue;
            }
            let f = csv_line(t);
            let Some((family, a, b, _)) = cidr(&f[0]) else { continue };
            if let Some(scope) = scope {
                let i = scope.partition_point(|&(sf, sa, _)| (sf, sa) <= (family, a));
                if i == 0 || !(scope[i - 1].0 == family && scope[i - 1].2 >= b) {
                    continue;
                }
            }
            let Some(cc) = f.get(1).and_then(|c| country(c)) else { continue };
            let point = Point {
                cc,
                region: f.get(2).map(|r| clean(r)).unwrap_or_default(),
                city: f.get(3).map(|r| clean(r)).unwrap_or_default(),
                lat: None,
                lon: None,
                feed: Some(name.to_owned()),
                provisional,
            };
            self.push(to_keys(family, a, b), FEED, point);
            kept += 1;
        }
        Ok(kept)
    }

    /// Ranges whose Chinese carrier netname names the province (whois::Discovery).
    pub fn provinces(&mut self, list: &[(Family, u128, u128, &str)]) {
        for &(family, a, b, name) in list {
            let point = Point { cc: "CN".into(), region: name.to_owned(), city: String::new(), lat: None, lon: None, feed: None, provisional: false };
            self.push(to_keys(family, a, b), CNPROV, point);
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Adjustments from the feedback loop (D1 tables exported by the workflow): curated overrides, measured checks and
// visitor reports. They are applied after fusion, in that order of priority.

#[derive(Clone, Debug)]
pub enum Adjust {
    /// A curated geo value with its reason.
    Override(Value),
    /// A Globalping probe within ~150 km placed the target in its city.
    Located { cc: String, city: String, lat: f64, lon: f64, radius_km: u32 },
    /// A service its operator documents as anycast (pipeline/data/anycast.json).
    Documented(String),
    /// Probe RTTs ruled out the database location.
    Falsified,
    /// Probes far apart all reached the target too fast for one location.
    Anycast,
    /// Three or more independent visitors reported the same place.
    Feedback { cc: String, city: Option<String> },
}

impl Adjust {
    pub fn priority(&self) -> u8 {
        match self {
            Adjust::Override(_) => 4,
            Adjust::Documented(_) => 3,
            Adjust::Located { .. } | Adjust::Falsified | Adjust::Anycast => 2,
            Adjust::Feedback { .. } => 1,
        }
    }
}

pub fn adjusted(base: Option<Value>, adjust: Option<&Adjust>) -> Option<Value> {
    let Some(adjust) = adjust else { return base };
    match adjust {
        Adjust::Override(v) => {
            let mut v = v.clone();
            v["rule"] = json!("override");
            v["sources"] = json!(["curated"]);
            Some(v)
        }
        Adjust::Documented(name) => Some(json!({"level": "anycast", "anycast": true, "confidence": 0.95, "rule": "documented-anycast", "sources": [name]})),
        Adjust::Anycast => Some(json!({"level": "anycast", "anycast": true, "confidence": 0.9, "rule": "measured-anycast", "sources": ["globalping"]})),
        Adjust::Located { cc, city, lat, lon, radius_km } => Some(json!({
            "level": "city", "cc": cc, "region": null, "city": city, "lat": (lat * 100.0).round() / 100.0, "lon": (lon * 100.0).round() / 100.0,
            "radiusKm": radius_km, "confidence": 0.95, "rule": "measured", "sources": ["globalping"],
        })),
        Adjust::Falsified => base.map(|mut v| {
            // The measured RTTs rule out the database's city; keep only the country, flagged.
            if v["level"] == "city" || v["level"] == "region" {
                for key in ["region", "city", "lat", "lon", "radiusKm"] {
                    v[key] = Value::Null;
                }
                v["level"] = json!("country");
                v["confidence"] = json!(0.4);
                v["rule"] = json!("measured-conflict");
                v["conflict"] = json!(true);
            }
            v
        }),
        Adjust::Feedback { cc, city } => {
            if base.as_ref().is_some_and(|v| v["cc"] == json!(cc) && (city.is_none() || v["city"] == json!(city))) {
                return base;
            }
            Some(json!({
                "level": if city.is_some() { "city" } else { "country" }, "cc": cc, "region": null, "city": city,
                "lat": null, "lon": null, "radiusKm": city.as_ref().map(|_| 50), "confidence": 0.6,
                "rule": "feedback", "sources": ["visitors"],
            }))
        }
    }
}

/// Reads the workflow's export of the D1 feedback tables: {"checks":[…],"feedback":[…],"overrides":[…]}.
/// Documented anycast services: the /24 or /48 around each listed address, the smallest blocks routed on their own.
pub fn documented_anycast(table: &Value) -> Option<Vec<(KeyRange, Adjust)>> {
    let mut out = Vec::new();
    for service in table["services"].as_array()? {
        let name = service["name"].as_str()?;
        for address in service["addresses"].as_array()? {
            let (family, start) = parse_ip(address.as_str()?)?;
            let host = if family == Family::V4 { (1u128 << 8) - 1 } else { (1u128 << 80) - 1 };
            out.push((to_keys(family, start & !host, start | host), Adjust::Documented(name.to_owned())));
        }
    }
    Some(out)
}

pub fn adjustments(data: &Value) -> Vec<(KeyRange, Adjust)> {
    let mut out = Vec::new();
    for row in data["overrides"].as_array().into_iter().flatten() {
        let (Some(prefix), Some(geo)) = (row["prefix"].as_str(), row["geo"].as_str()) else { continue };
        let (Some((family, a, b, _)), Ok(v)) = (cidr(prefix), serde_json::from_str::<Value>(geo)) else { continue };
        if v.is_object() {
            out.push((to_keys(family, a, b), Adjust::Override(v)));
        }
    }
    for row in data["checks"].as_array().into_iter().flatten() {
        let Some((family, a, b, _)) = row["network"].as_str().and_then(cidr) else { continue };
        let result: Value = row["result"].as_str().and_then(|r| serde_json::from_str(r).ok()).unwrap_or(Value::Null);
        let adjust = match row["verdict"].as_str() {
            Some("anycast") => Adjust::Anycast,
            Some("falsified") => Adjust::Falsified,
            Some("located") => {
                let l = &result["located"];
                let (Some(lat), Some(lon), Some(cc)) = (l["lat"].as_f64(), l["lon"].as_f64(), l["country"].as_str()) else { continue };
                Adjust::Located { cc: cc.to_owned(), city: l["city"].as_str().unwrap_or("").to_owned(), lat, lon,
                    radius_km: l["radiusKm"].as_u64().unwrap_or(150) as u32 }
            }
            _ => continue,
        };
        out.push((to_keys(family, a, b), adjust));
    }
    for row in data["feedback"].as_array().into_iter().flatten() {
        let Some((family, a, b, _)) = row["network"].as_str().and_then(cidr) else { continue };
        let Some(cc) = row["cc"].as_str().and_then(country) else { continue };
        if row["reporters"].as_u64().unwrap_or(0) < 3 {
            continue;
        }
        let city = row["city"].as_str().map(str::trim).filter(|c| !c.is_empty()).map(str::to_owned);
        out.push((to_keys(family, a, b), Adjust::Feedback { cc, city }));
    }
    out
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

/// Networks for which the city databases repeat the operator's head office: that city says who owns a range, not where it
/// answers. Add one only after measuring it. Google's, in December 2026, with how many of their ranges both databases put
/// in Mountain View:
/// - AS15169: 57 of 88 sampled. Of the 11 such addresses that answered a ping none was there (three were in Singapore,
///   three in western Europe, one on the US east coast, and four answered within 2 ms on three continents at once).
/// - AS396982, Google Cloud: 24 of 393 sampled, and 2 of 80 in IPv6, though none of its regions is there. Seven answered
///   and none was there: six answered Ashburn or Singapore sooner than fibre from Mountain View allows, and one answered
///   within 2 ms on three continents at once. A range in a region Google publishes keeps that region's city.
/// - AS36040, YouTube: 19 of 84, and 32 of 57 in IPv6. Of 43 pinged 41 answered and none was there; 24 were within 3 ms
///   of São Paulo, Frankfurt or Los Angeles.
/// - AS43515, YouTube, and AS19527, which announce many ranges together: 11 of 196. Only two of those ranges answered,
///   both about 14 ms from Ashburn.
///
/// Not AS36492, Google's Wi-Fi network: the databases put all 18 of its IPv4 ranges there too, but the eight that answered
/// were 1 to 5 ms from San Jose, so there the city is right.
const HEAD_OFFICES: [(&[u32], &str, &str); 1] = [(&[15169, 396982, 36040, 43515, 19527], "US", "Mountain View")];

/// (country, city) of the head office the databases repeat for this network.
pub fn head_office(asn: u32) -> Option<(&'static str, &'static str)> {
    HEAD_OFFICES.iter().find(|o| o.0.contains(&asn)).map(|o| (o.1, o.2))
}

/// Leaves out the claims that only repeat the head office. A source without a city that names the head office's country
/// goes with them: measured against the same addresses, its answer was as wrong. Whatever is left decides as usual, down to
/// the registry's country.
///
/// IP2Location's place may be all that is left: Google's own server names confirm 44 of 50 such ranges of AS15169. DB-IP's
/// may not: it needs another source that names the same country. In December 2026 118 ranges were placed on its word alone
/// and 56 of them answered pings: 28 faster than possible from there, five from there or nearby, and 23 left it open. Where
/// ipinfo named another country, on YouTube's networks, 13 answered: all fitted ipinfo's, and 12 ruled DB-IP's place out.
/// The same goes for a build without IP2Location, like those from 1 January 2027 on.
pub fn without_head_office<'a>(points: [Option<&'a Point>; 5], office: (&str, &str)) -> [Option<&'a Point>; 5] {
    let [feed, dbip, i2l, ipinfo, province] = points;
    // DB-IP can add a district: "San Francisco (South of Market)".
    let repeats = |p: &Point| p.cc == office.0 && same_name(p.city.split(" (").next().unwrap_or(""), office.1);
    let alone = dbip.is_some() && i2l.is_none();
    if !alone && ![dbip, i2l].into_iter().flatten().any(repeats) {
        return points;
    }
    let ipinfo = ipinfo.filter(|p| p.cc != office.0);
    let dbip = dbip.filter(|d| !repeats(d) && [feed, ipinfo].into_iter().flatten().any(|p| p.cc == d.cc));
    [feed, dbip, i2l.filter(|p| !repeats(p)), ipinfo, province]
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
pub fn fuse(points: [Option<&Point>; 5], registry_cc: Option<&str>, anycast: bool, cloud: Option<&CloudSite>) -> Option<Value> {
    let [feed, dbip, i2l, ipinfo, province] = points;
    if !anycast {
        // The provider's published region places its addresses in that region's metro.
        if let Some(site) = cloud {
            return Some(json!({
                "level": "city", "cc": site.cc, "region": null, "city": site.city, "lat": site.lat, "lon": site.lon,
                "radiusKm": 50, "confidence": 0.9, "rule": "cloud-region", "sources": ["cloud"],
            }));
        }
    }
    // Two databases that agree within 50 km outrank an unvetted whois geofeed: measured against RIPE Atlas, such
    // feeds often describe a PoP rather than the users (83% within 100 km against 93% for agreeing databases).
    let databases_agree = match (dbip, i2l) {
        (Some(a), Some(b)) => a.cc == b.cc && !a.city.is_empty() && coords(a).zip(coords(b)).is_some_and(|(pa, pb)| km(pa, pb) <= 50.0),
        _ => false,
    };
    // A whois geofeed without measured reputation counts only where it agrees with the databases.
    let feed = match feed {
        Some(f) if f.provisional && databases_agree => None,
        Some(f) if f.provisional => {
            let agrees_city = [dbip, i2l].into_iter().flatten().any(|p| p.cc == f.cc && same_name(&p.city, &f.city));
            let agrees_cc = [dbip, i2l, ipinfo].into_iter().flatten().any(|p| p.cc == f.cc) || registry_cc == Some(f.cc.as_str());
            if agrees_city {
                feed
            } else if agrees_cc {
                return Some(json!({
                    "level": "country", "cc": f.cc, "region": null, "city": null, "lat": null, "lon": null, "radiusKm": null,
                    "confidence": 0.6, "rule": "geofeed-country", "sources": [format!("geofeed:{}", f.feed.as_deref().unwrap_or("whois"))],
                }));
            } else {
                None
            }
        }
        other => other,
    };
    let mut fused = fuse_inner([feed, dbip, i2l, ipinfo], registry_cc, anycast);
    // An unvetted feed decides only where the databases disagree; Atlas measures those answers at about 73% within
    // 100 km, so they carry a wider radius and lower confidence until sampling earns the feed a reputation.
    if let (Some(v), Some(f)) = (fused.as_mut(), feed) {
        if f.provisional && v["rule"] == "geofeed" {
            v["radiusKm"] = json!(100);
            v["confidence"] = json!(0.6);
            v["provisional"] = json!(true);
        }
    }
    // A Chinese carrier's netname names the province: refine country-level answers for China.
    match (fused, province) {
        (Some(v), Some(p)) if v["level"] == "country" && v["cc"] == "CN" => Some(json!({
            "level": "region", "cc": "CN", "region": p.region, "city": null, "lat": null, "lon": null, "radiusKm": 300,
            "confidence": 0.6, "rule": "cn-netname", "sources": ["cn-netname", v["rule"]],
        })),
        (other, _) => other,
    }
}

fn fuse_inner(points: [Option<&Point>; 4], registry_cc: Option<&str>, anycast: bool) -> Option<Value> {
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
        Point { cc: cc.into(), region: region.into(), city: city.into(), lat: Some((lat * 100.0) as i32), lon: Some((lon * 100.0) as i32), feed: None, provisional: false }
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
    fn adjustments_apply_in_priority_order() {
        let data = json!({
            "overrides": [{"prefix": "192.0.2.0/24", "geo": "{\"level\":\"city\",\"cc\":\"NL\",\"city\":\"Delft\"}"}],
            "checks": [
                {"network": "198.51.100.0/24", "verdict": "located", "result": "{\"located\":{\"lat\":50.1,\"lon\":8.7,\"city\":\"Frankfurt\",\"country\":\"DE\",\"radiusKm\":140}}"},
                {"network": "203.0.113.0/24", "verdict": "falsified", "result": "{}"},
                {"network": "203.0.112.0/24", "verdict": "consistent", "result": "{}"}
            ],
            "feedback": [{"network": "100.64.0.0/24", "cc": "fr", "city": "Paris", "reporters": 3}, {"network": "100.64.1.0/24", "cc": "FR", "reporters": 2}]
        });
        let list = adjustments(&data);
        assert_eq!(list.len(), 4, "consistent checks and thin feedback are ignored");
        let base = json!({"level": "city", "cc": "DE", "city": "Berlin", "region": "Berlin", "lat": 52.5, "lon": 13.4, "radiusKm": 100, "rule": "db-single"});
        assert_eq!(adjusted(Some(base.clone()), Some(&list[0].1)).unwrap()["city"], "Delft");
        assert_eq!(adjusted(Some(base.clone()), Some(&list[1].1)).unwrap()["rule"], "measured");
        let f = adjusted(Some(base.clone()), Some(&list[2].1)).unwrap();
        assert_eq!((f["level"].as_str(), f["city"].is_null(), f["conflict"].as_bool()), (Some("country"), true, Some(true)));
        assert_eq!(adjusted(Some(base), Some(&list[3].1)).unwrap()["rule"], "feedback");
    }

    #[test]
    fn documented_anycast_covers_the_routed_block() {
        let table: Value = serde_json::from_str(include_str!("../data/anycast.json")).unwrap();
        let list = documented_anycast(&table).expect("every service has a name and valid addresses");
        let find = |ip: &str| {
            let (family, value) = parse_ip(ip).unwrap();
            let key = to_keys(family, value, value).start;
            list.iter().find(|(keys, _)| keys.family == family && keys.start <= key && key <= keys.end).map(|(_, a)| a)
        };
        let city = json!({"level": "city", "cc": "US", "city": "Mountain View", "lat": 37.4, "lon": -122.1, "rule": "db-agree"});
        // The last two are ns4.google.com, in the same block as a Cloud DNS name server, and a Cloud DNS name server itself.
        for ip in ["8.8.8.8", "8.8.8.200", "1.1.1.1", "2001:4860:4860::8844", "2620:fe::9", "199.7.83.42", "216.239.38.10", "2001:4860:4802:38::6a"] {
            let v = adjusted(Some(city.clone()), find(ip)).unwrap();
            assert_eq!((v["level"].as_str(), v["cc"].is_null()), (Some("anycast"), true), "{ip}");
        }
        assert!(find("8.8.9.8").is_none() && find("2001:4860:4861::1").is_none());
        assert!(documented_anycast(&json!({"services": [{"name": "x", "addresses": ["nope"]}]})).is_none());
        let located = Adjust::Falsified;
        assert!(Adjust::Documented("x".into()).priority() > located.priority());
        assert!(Adjust::Override(json!({})).priority() > Adjust::Documented("x".into()).priority());
    }
    #[test]
    fn cloud_regions_provisional_feeds_and_provinces() {
        let site = CloudSite { city: "Ashburn".into(), cc: "US".into(), lat: 39.04, lon: -77.49 };
        let db = p("US", "Ohio", "Columbus", 39.96, -83.0);
        assert_eq!(fuse([None, Some(&db), None, None, None], None, false, Some(&site)).unwrap()["rule"], "cloud-region");
        let mut feed = p("NL", "", "Amsterdam", 0.0, 0.0);
        feed.provisional = true;
        feed.feed = Some("example.net".into());
        let nl = p("NL", "North Holland", "Amsterdam", 52.37, 4.9);
        let v = fuse([Some(&feed), Some(&nl), None, None, None], None, false, None).unwrap();
        assert_eq!((v["rule"].as_str(), v["radiusKm"].as_u64(), v["provisional"].as_bool()), (Some("geofeed"), Some(100), Some(true)));
        let utrecht = p("NL", "Utrecht", "Utrecht", 52.09, 5.12);
        assert_eq!(fuse([Some(&feed), Some(&utrecht), None, None, None], None, false, None).unwrap()["rule"], "geofeed-country");
        // Agreeing databases outrank a provisional feed even when one of them names the feed's city.
        let nl2 = p("NL", "North Holland", "Amsterdam", 52.36, 4.91);
        assert_eq!(fuse([Some(&feed), Some(&nl), Some(&nl2), None, None], None, false, None).unwrap()["rule"], "db-agree");
        let de = p("DE", "Berlin", "Berlin", 52.5, 13.4);
        assert_eq!(fuse([Some(&feed), Some(&de), None, None, None], Some("DE"), false, None).unwrap()["rule"], "db-single", "an unsupported provisional feed is ignored");
        let cn = p("CN", "", "", 0.0, 0.0);
        let mut gd = p("CN", "Guangdong", "", 0.0, 0.0);
        gd.lat = None;
        let v = fuse([None, Some(&cn), Some(&p("CN", "", "", 0.0, 0.0)), None, Some(&gd)], Some("CN"), false, None).unwrap();
        assert_eq!((v["rule"].as_str(), v["region"].as_str()), (Some("cn-netname"), Some("Guangdong")));
    }

    #[test]
    fn a_head_office_is_not_a_place() {
        let office = head_office(15169).unwrap();
        for google in [396982, 36040, 43515, 19527] {
            assert_eq!(head_office(google), Some(office), "AS{google}");
        }
        assert!(head_office(36492).is_none(), "Google's Wi-Fi network does answer from there");
        assert!(head_office(13335).is_none());
        let a = p("US", "California", "Mountain View", 37.42, -122.08);
        let b = p("US", "California", "Mountain View (Shoreline)", 37.40, -122.07);
        let us = p("US", "", "", 0.0, 0.0);
        let be = p("BE", "", "", 0.0, 0.0);
        let decide = |points| fuse(without_head_office(points, office), Some("US"), false, None).unwrap();
        // Three sources that all repeat it leave only where the range is registered.
        let v = decide([None, Some(&a), Some(&b), Some(&us), None]);
        assert_eq!((v["rule"].as_str(), v["cc"].as_str(), v["city"].is_null()), (Some("registry"), Some("US"), true));
        // Another country is evidence of its own.
        let v = decide([None, Some(&a), Some(&b), Some(&be), None]);
        assert_eq!((v["rule"].as_str(), v["cc"].as_str(), v["city"].is_null()), (Some("country-vote"), Some("BE"), true));
        // While IP2Location repeats the office, or is missing from the build, a place only DB-IP names is not, whatever the
        // country. It does not cancel out ipinfo's country either.
        let chicago = p("US", "Illinois", "Chicago", 41.88, -87.63);
        let toronto = p("CA", "Ontario", "Toronto", 43.65, -79.38);
        for (alone, other) in [(&chicago, Some(&a)), (&toronto, Some(&a)), (&chicago, None), (&toronto, None)] {
            let v = decide([None, Some(alone), other, Some(&us), None]);
            assert_eq!((v["rule"].as_str(), v["cc"].as_str(), v["city"].is_null()), (Some("registry"), Some("US"), true), "{}", alone.city);
            assert_eq!(decide([None, Some(alone), other, Some(&be), None])["cc"], "BE", "{}", alone.city);
        }
        // It counts once another source names its country. IP2Location's place always counts.
        let canada = p("CA", "", "", 0.0, 0.0);
        let v = decide([None, Some(&toronto), Some(&a), Some(&canada), None]);
        assert_eq!((v["cc"].as_str(), &v["sources"]), (Some("CA"), &json!(["dbip", "ipinfo"])));
        let mut whois = p("CA", "CA-ON", "Toronto", 0.0, 0.0);
        whois.provisional = true;
        assert_eq!(decide([Some(&whois), Some(&toronto), Some(&a), Some(&us), None])["city"], "Toronto");
        assert_eq!(decide([None, Some(&a), Some(&chicago), Some(&us), None])["city"], "Chicago");
        // Where neither database names a place, nothing repeats the office and ipinfo's country stands.
        assert_eq!(decide([None, None, None, Some(&us), None])["rule"], "country-vote");
        // So is another city, and an operator's own feed.
        let london = p("GB", "England", "London", 51.51, -0.13);
        let v = decide([None, Some(&london), Some(&london), Some(&us), None]);
        assert_eq!((v["rule"].as_str(), v["city"].as_str()), (Some("db-agree"), Some("London")));
        let mut feed = p("US", "US-CA", "Mountain View", 0.0, 0.0);
        feed.feed = Some("google".into());
        assert_eq!(decide([Some(&feed), Some(&a), Some(&b), None, None])["rule"], "geofeed");
    }

    #[test]
    fn fusion_rules() {
        let a = p("DE", "Hesse", "Frankfurt am Main", 50.11, 8.68);
        let b = p("DE", "Hessen", "Frankfurt", 50.12, 8.70);
        let v = fuse([None, Some(&a), Some(&b), None, None], Some("DE"), false, None).unwrap();
        assert_eq!((v["rule"].as_str(), v["level"].as_str()), (Some("db-agree"), Some("city")));
        let far = p("DE", "Bavaria", "Munich", 48.14, 11.58);
        let v = fuse([None, Some(&a), Some(&far), None, None], Some("DE"), false, None).unwrap();
        assert_eq!(v["rule"], "country-vote");
        assert_eq!(v["cc"], "DE");
        let us = p("US", "", "", 0.0, 0.0);
        let v = fuse([None, Some(&a), Some(&us), Some(&us), None], Some("NL"), false, None).unwrap();
        assert_eq!((v["rule"].as_str(), v["cc"].as_str()), (Some("country-vote"), Some("US")), "two sources outvote one");
        let v = fuse([None, Some(&a), Some(&us), Some(&p("NL", "", "", 0.0, 0.0)), None], Some("FR"), false, None).unwrap();
        assert_eq!(v["rule"], "registry");
        assert_eq!(v["conflict"], true);
        let mut feed = p("NL", "NL-NH", "Amsterdam", 0.0, 0.0);
        feed.feed = Some("digitalocean".into());
        let v = fuse([Some(&feed), Some(&a), None, None, None], Some("DE"), false, None).unwrap();
        assert_eq!((v["rule"].as_str(), v["city"].as_str()), (Some("geofeed"), Some("Amsterdam")));
        let v = fuse([None, Some(&a), None, Some(&p("DE", "", "", 0.0, 0.0)), None], Some("DE"), false, None).unwrap();
        assert_eq!(v["rule"], "db-single");
        assert!(fuse([None, None, None, None, None], None, false, None).is_none());
        assert_eq!(fuse([None, Some(&a), None, None, None], None, true, None).unwrap()["level"], "anycast");
    }
}
