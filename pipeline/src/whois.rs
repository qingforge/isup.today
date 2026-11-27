//! Streaming reader for RIR whois dumps (RPSL): geofeed references (RFC 9092) with the ranges they may describe,
//! and Chinese carrier netnames that encode the province (CHINANET-GD, UNICOM-FJLY, CNC-FJFZ, CMNET-ningxia …).
//!
//! The dumps are hundreds of megabytes uncompressed, so objects are read one at a time and only the few
//! attributes needed are kept.

use crate::addr::{cidr, parse_ip, Family};
use anyhow::Result;
use std::collections::BTreeMap;
use std::io::BufRead;

/// Inclusive full-address range.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Range {
    pub family: Family,
    pub start: u128,
    pub end: u128,
}

#[derive(Default)]
pub struct Discovery {
    /// Geofeed URL -> the inetnum/inet6num ranges that reference it (RFC 9092 §5 scope).
    pub feeds: BTreeMap<String, Vec<Range>>,
    /// (range, ISO 3166-2:CN province code)
    pub provinces: Vec<(Range, &'static str)>,
    pub objects: u64,
}

/// ISO 3166-2:CN province codes with English names, and the spellings carriers use in netnames.
pub const PROVINCES: [(&str, &str); 31] = [
    ("BJ", "Beijing"), ("TJ", "Tianjin"), ("HE", "Hebei"), ("SX", "Shanxi"), ("NM", "Inner Mongolia"), ("LN", "Liaoning"),
    ("JL", "Jilin"), ("HL", "Heilongjiang"), ("SH", "Shanghai"), ("JS", "Jiangsu"), ("ZJ", "Zhejiang"), ("AH", "Anhui"),
    ("FJ", "Fujian"), ("JX", "Jiangxi"), ("SD", "Shandong"), ("HA", "Henan"), ("HB", "Hubei"), ("HN", "Hunan"),
    ("GD", "Guangdong"), ("GX", "Guangxi"), ("HI", "Hainan"), ("CQ", "Chongqing"), ("SC", "Sichuan"), ("GZ", "Guizhou"),
    ("YN", "Yunnan"), ("XZ", "Tibet"), ("SN", "Shaanxi"), ("GS", "Gansu"), ("QH", "Qinghai"), ("NX", "Ningxia"), ("XJ", "Xinjiang"),
];

pub fn province_name(code: &str) -> Option<&'static str> {
    PROVINCES.iter().find(|(c, _)| *c == code).map(|(_, n)| *n)
}

/// The province encoded in a Chinese carrier netname, if any. National or backbone pools have no province.
pub fn netname_province(netname: &str) -> Option<&'static str> {
    let upper = netname.to_ascii_uppercase();
    let (carrier, rest) = upper.split_once('-')?;
    if !matches!(carrier, "CHINANET" | "UNICOM" | "CNC" | "CNCGROUP" | "CMNET" | "CHINAMOBILE" | "CTTNET" | "CHINATELECOM") {
        return None;
    }
    if rest.starts_with("BACKBONE") || rest.starts_with("CN") && rest.len() == 2 {
        return None;
    }
    // Full pinyin names first (CMNET-ningxia), then the two-letter code at the start of the suffix (FJLY → FJ).
    let lower = rest.to_ascii_lowercase();
    if let Some((code, _)) = PROVINCES.iter().find(|(_, name)| lower.starts_with(&name.to_ascii_lowercase().replace(' ', ""))) {
        return Some(code);
    }
    let code: String = rest.chars().take(2).collect();
    PROVINCES.iter().find(|(c, _)| *c == code).map(|(c, _)| *c)
}

fn object_range(key: &str, value: &str) -> Option<Range> {
    if key == "inet6num" {
        let (family, start, end, _) = cidr(value)?;
        return Some(Range { family, start, end });
    }
    let (a, b) = value.split_once(" - ").or_else(|| value.split_once('-'))?;
    let (fa, start) = parse_ip(a.trim())?;
    let (fb, end) = parse_ip(b.trim())?;
    (fa == fb && start <= end).then_some(Range { family: fa, start, end })
}

/// A geofeed URL from `geofeed:` or a "Geofeed https://…" remark.
pub fn geofeed_url(key: &str, value: &str) -> Option<String> {
    let v = value.trim();
    let url = if key == "geofeed" {
        v
    } else if key == "remarks" {
        let lower = v.to_ascii_lowercase();
        if !lower.starts_with("geofeed") {
            return None;
        }
        v[7..].trim_start_matches(':').trim()
    } else {
        return None;
    };
    (url.starts_with("https://") && url.len() <= 512 && !url.contains(char::is_whitespace)).then(|| url.to_owned())
}

impl Discovery {
    /// Reads one dump. `provinces` enables the netname scan (APNIC, where Chinese carriers register).
    pub fn read(&mut self, reader: impl BufRead, provinces: bool) -> Result<()> {
        let mut range: Option<Range> = None;
        let mut urls: Vec<String> = Vec::new();
        let (mut netname, mut country) = (String::new(), String::new());
        let mut buf = Vec::new();
        let mut reader = reader;
        let flush = |range: &mut Option<Range>, urls: &mut Vec<String>, netname: &mut String, country: &mut String, d: &mut Discovery| {
            if let Some(r) = range.take() {
                d.objects += 1;
                for url in urls.drain(..) {
                    d.feeds.entry(url).or_default().push(r);
                }
                if provinces && country.eq_ignore_ascii_case("CN") {
                    if let Some(code) = netname_province(netname) {
                        d.provinces.push((r, code));
                    }
                }
            }
            urls.clear();
            netname.clear();
            country.clear();
        };
        loop {
            buf.clear();
            if reader.read_until(b'\n', &mut buf)? == 0 {
                break;
            }
            let line = String::from_utf8_lossy(&buf);
            let line = line.trim_end();
            if line.is_empty() {
                flush(&mut range, &mut urls, &mut netname, &mut country, self);
                continue;
            }
            if line.starts_with(['#', '%', ' ', '\t', '+']) {
                continue;
            }
            let Some((key, value)) = line.split_once(':') else { continue };
            let key = key.trim().to_ascii_lowercase();
            match key.as_str() {
                "inetnum" | "inet6num" => {
                    flush(&mut range, &mut urls, &mut netname, &mut country, self);
                    range = object_range(&key, value.trim());
                }
                "netname" => netname = value.trim().to_owned(),
                "country" if country.is_empty() => country = value.trim().to_owned(),
                "geofeed" | "remarks" => {
                    if let Some(url) = geofeed_url(&key, value) {
                        urls.push(url);
                    }
                }
                _ => {}
            }
        }
        flush(&mut range, &mut urls, &mut netname, &mut country, self);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provinces_from_netnames() {
        assert_eq!(netname_province("CHINANET-GD"), Some("GD"));
        assert_eq!(netname_province("UNICOM-FJLY"), Some("FJ"));
        assert_eq!(netname_province("CNC-FJFZ"), Some("FJ"));
        assert_eq!(netname_province("CMNET-ningxia"), Some("NX"));
        assert_eq!(netname_province("CHINANET-BACKBONE"), None);
        assert_eq!(netname_province("UNICOM-CN"), None);
        assert_eq!(netname_province("UNICOM-GL"), None);
        assert_eq!(netname_province("ALIBABA-CN-NET"), None);
        assert_eq!(province_name("XJ"), Some("Xinjiang"));
    }

    #[test]
    fn reads_geofeeds_and_provinces() {
        let dump = "% comment\n\
            inetnum:        193.32.249.0 - 193.32.249.255\nnetname: ESAB\ncountry: SE\ngeofeed: https://www.31173.se/geo.csv\n\n\
            inet6num:       2a10:1234::/32\nremarks: Geofeed https://example.net/feed.csv\nremarks: other\n\n\
            inetnum: 1.80.0.0 - 1.95.255.255\nnetname: CHINANET-SN\ncountry: CN\n\n\
            inetnum: 10.0.0.0 - 10.0.0.255\ngeofeed: http://insecure.example/geo.csv\n";
        let mut d = Discovery::default();
        d.read(dump.as_bytes(), true).unwrap();
        assert_eq!(d.objects, 4);
        assert_eq!(d.feeds.len(), 2, "plain http feeds are ignored");
        assert_eq!(d.feeds["https://www.31173.se/geo.csv"][0].start, 0xc120_f900);
        assert_eq!(d.feeds["https://example.net/feed.csv"][0].family, Family::V6);
        assert_eq!(d.provinces, vec![(Range { family: Family::V4, start: 0x0150_0000, end: 0x015f_ffff }, "SN")]);
    }
}
