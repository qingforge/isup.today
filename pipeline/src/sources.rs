//! Parsers for the P0 sources: IANA special-purpose registries, RIR delegated-extended files and the cloud
//! providers' published ranges. Every parser returns claims with JSON values; `build` interns them.

use crate::addr::{cidr, format_ip, parse_ip, to_keys, Family, KeyRange};
use anyhow::{Context, Result};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub const PRIO_SPECIAL: u8 = 3;
pub const PRIO_DELEGATED: u8 = 2;
pub const PRIO_CLOUD: u8 = 1;

#[derive(Clone, Debug)]
pub struct RawClaim {
    pub keys: KeyRange,
    pub priority: u8,
    pub value: Value,
}

/// Minimal RFC 4180 reader: quoted fields, doubled quotes, commas and newlines inside quotes.
pub fn csv_rows(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    field.push('"');
                    chars.next();
                } else {
                    quoted = false;
                }
            } else {
                field.push(c);
            }
            continue;
        }
        match c {
            '"' => quoted = true,
            ',' => row.push(std::mem::take(&mut field)),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            _ => field.push(c),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

/// IANA iana-ipv{4,6}-special-registry.csv. The address column can hold several prefixes and footnote marks.
pub fn iana_special(text: &str) -> Vec<RawClaim> {
    let mut out = Vec::new();
    for row in csv_rows(text).into_iter().skip(1) {
        if row.len() < 9 {
            continue;
        }
        let rfc = row[2].replace(['[', ']'], "").split_whitespace().collect::<Vec<_>>().join(" ");
        let reachable = match row[8].trim() {
            s if s.starts_with("True") => Some(true),
            s if s.starts_with("False") => Some(false),
            _ => None,
        };
        let value = json!({"special": row[1].trim(), "rfc": rfc, "globallyReachable": reachable});
        for token in row[0].split(|c: char| c == ',' || c.is_whitespace()) {
            if let Some((family, start, end, _)) = cidr(token) {
                out.push(RawClaim { keys: to_keys(family, start, end), priority: PRIO_SPECIAL, value: value.clone() });
            }
        }
    }
    out
}

fn iso_date(value: &str) -> Option<String> {
    (value.len() == 8 && value.bytes().all(|b| b.is_ascii_digit()) && value != "00000000")
        .then(|| format!("{}-{}-{}", &value[..4], &value[4..6], &value[6..]))
}

/// RIR delegated-extended statistics: registry|cc|type|start|value|date|status|opaque-id
pub fn delegated(text: &str) -> Result<Vec<RawClaim>> {
    let mut out = Vec::new();
    for line in text.lines() {
        if line.starts_with('#') {
            continue;
        }
        let f: Vec<&str> = line.split('|').collect();
        if f.len() < 7 || !(f[2] == "ipv4" || f[2] == "ipv6") || f[3] == "*" {
            continue; // version line, summary lines and ASN rows
        }
        let (family, start) = parse_ip(f[3]).with_context(|| format!("bad start address in: {line}"))?;
        let end = match family {
            Family::V4 => {
                let count: u128 = f[4].parse().with_context(|| format!("bad count in: {line}"))?;
                anyhow::ensure!(count >= 1 && start + count - 1 <= u32::MAX as u128, "bad IPv4 range in: {line}");
                start + count - 1
            }
            Family::V6 => {
                let len: u32 = f[4].parse().with_context(|| format!("bad prefix length in: {line}"))?;
                anyhow::ensure!(len <= 128, "bad IPv6 prefix in: {line}");
                if len == 0 { u128::MAX } else { start | (u128::MAX >> len) }
            }
        };
        let cc = f[1].trim();
        let value = json!({
            "rir": f[0],
            "cc": if cc.len() == 2 && cc.bytes().all(|b| b.is_ascii_uppercase()) && cc != "ZZ" { Some(cc) } else { None },
            "status": f[6],
            "date": iso_date(f[5]),
            "range": format!("{} - {}", format_ip(family, start), format_ip(family, end)),
            "opaqueId": f.get(7).filter(|s| !s.is_empty()),
        });
        out.push(RawClaim { keys: to_keys(family, start, end), priority: PRIO_DELEGATED, value });
    }
    Ok(out)
}

/// Collects (provider, prefix) -> regions and services, then emits one claim per prefix.
#[derive(Default)]
pub struct CloudRanges {
    entries: BTreeMap<(String, String), (Vec<String>, Vec<String>)>,
}

impl CloudRanges {
    pub fn add(&mut self, provider: &str, prefix: &str, region: Option<&str>, service: Option<&str>) {
        let entry = self.entries.entry((provider.to_owned(), prefix.trim().to_owned())).or_default();
        if let Some(region) = region.filter(|r| !r.is_empty()) {
            if !entry.0.iter().any(|r| r == region) {
                entry.0.push(region.to_owned());
            }
        }
        if let Some(service) = service.filter(|s| !s.is_empty()) {
            if !entry.1.iter().any(|s| s == service) {
                entry.1.push(service.to_owned());
            }
        }
    }

    pub fn claims(self) -> (Vec<RawClaim>, BTreeMap<String, Vec<String>>) {
        let mut out = Vec::new();
        let mut samples: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for ((provider, prefix), (mut regions, mut services)) in self.entries {
            let Some((family, start, end, _)) = cidr(&prefix) else { continue };
            regions.sort();
            services.sort();
            let region = if regions.len() == 1 { Some(regions[0].clone()) } else { None };
            let value = json!({"cloud": {"provider": provider, "region": region, "services": services}});
            let list = samples.entry(provider.clone()).or_default();
            if list.len() < 3 {
                list.push(format_ip(family, start));
            }
            out.push(RawClaim { keys: to_keys(family, start, end), priority: PRIO_CLOUD, value });
        }
        (out, samples)
    }
}

pub fn aws(cloud: &mut CloudRanges, data: &Value) -> usize {
    let mut n = 0;
    for (list, key) in [("prefixes", "ip_prefix"), ("ipv6_prefixes", "ipv6_prefix")] {
        for row in data[list].as_array().into_iter().flatten() {
            if let Some(prefix) = row[key].as_str() {
                cloud.add("AWS", prefix, row["region"].as_str(), row["service"].as_str());
                n += 1;
            }
        }
    }
    n
}

pub fn gcp(cloud: &mut CloudRanges, data: &Value) -> usize {
    let mut n = 0;
    for row in data["prefixes"].as_array().into_iter().flatten() {
        let prefix = row["ipv4Prefix"].as_str().or_else(|| row["ipv6Prefix"].as_str());
        if let Some(prefix) = prefix {
            cloud.add("Google Cloud", prefix, row["scope"].as_str(), row["service"].as_str());
            n += 1;
        }
    }
    n
}

pub fn oracle(cloud: &mut CloudRanges, data: &Value) -> usize {
    let mut n = 0;
    for region in data["regions"].as_array().into_iter().flatten() {
        for row in region["cidrs"].as_array().into_iter().flatten() {
            if let Some(prefix) = row["cidr"].as_str() {
                let service = row["tags"].as_array().and_then(|t| t.first()).and_then(|t| t.as_str());
                cloud.add("Oracle Cloud", prefix, region["region"].as_str(), service);
                n += 1;
            }
        }
    }
    n
}

pub fn fastly(cloud: &mut CloudRanges, data: &Value) -> usize {
    let mut n = 0;
    for list in ["addresses", "ipv6_addresses"] {
        for prefix in data[list].as_array().into_iter().flatten().filter_map(|v| v.as_str()) {
            cloud.add("Fastly", prefix, None, None);
            n += 1;
        }
    }
    n
}

pub fn plain_list(cloud: &mut CloudRanges, provider: &str, text: &str) -> usize {
    let mut n = 0;
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
        if cidr(line).is_some() {
            cloud.add(provider, line, None, None);
            n += 1;
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_handles_quotes() {
        let rows = csv_rows("a,b\n\"1, 2\",\"say \"\"hi\"\"\"\n");
        assert_eq!(rows, vec![vec!["a", "b"], vec!["1, 2", "say \"hi\""]]);
    }

    #[test]
    fn iana_rows_with_footnotes() {
        let text = "Address Block,Name,RFC,Allocation Date,Termination Date,Source,Destination,Forwardable,Globally Reachable,Reserved-by-Protocol\n\
                    \"192.0.0.0/24 [2]\",IETF Protocol Assignments,\"[RFC6890], Section 2.1\",2010-01,N/A,False,False,False,False,False\n\
                    10.0.0.0/8,Private-Use,[RFC1918],1996-02,N/A,True,True,True,False,False\n";
        let claims = iana_special(text);
        assert_eq!(claims.len(), 2);
        assert_eq!(claims[1].value["special"], "Private-Use");
        assert_eq!(claims[1].value["globallyReachable"], false);
        assert_eq!(claims[0].keys.start, 0xc000_0000);
    }

    #[test]
    fn delegated_rows() {
        let text = "2|arin|20261126|1|19700101|20261126|-0500\n\
                    arin|*|ipv4|*|1|summary\n\
                    arin|US|ipv4|8.0.0.0|16777216|19921201|allocated|abc\n\
                    arin||ipv4|23.128.0.0|768|00000000|available|\n\
                    apnic|JP|ipv6|2001:200::|35|19990813|allocated|A91\n\
                    apnic|JP|asn|173|1|20020801|allocated|A91\n";
        let claims = delegated(text).unwrap();
        assert_eq!(claims.len(), 3);
        assert_eq!(claims[0].keys.end, 0x08ff_ffff);
        assert_eq!(claims[0].value["date"], "1992-12-01");
        assert_eq!(claims[1].value["cc"], Value::Null);
        assert_eq!(claims[1].keys.end - claims[1].keys.start, 767);
        assert_eq!(claims[2].keys.start, 0x2001_0200_0000_0000);
        assert_eq!(claims[2].keys.end, 0x2001_0200_1fff_ffff);
    }

    #[test]
    fn cloud_merges_services() {
        let mut cloud = CloudRanges::default();
        cloud.add("AWS", "3.5.140.0/22", Some("ap-northeast-2"), Some("AMAZON"));
        cloud.add("AWS", "3.5.140.0/22", Some("ap-northeast-2"), Some("S3"));
        let (claims, samples) = cloud.claims();
        assert_eq!(claims.len(), 1);
        assert_eq!(claims[0].value["cloud"]["services"], json!(["AMAZON", "S3"]));
        assert_eq!(claims[0].value["cloud"]["region"], "ap-northeast-2");
        assert_eq!(samples["AWS"], vec!["3.5.140.0"]);
    }
}
