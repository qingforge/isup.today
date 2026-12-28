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

/// ASN rows of a delegated-extended file: (first ASN, count, value). Blocks larger than 65536 are skipped.
pub fn delegated_asns(text: &str) -> Vec<(u32, u32, Value)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let f: Vec<&str> = line.split('|').collect();
        if f.len() < 7 || f[2] != "asn" || f[3] == "*" || !(f[6] == "allocated" || f[6] == "assigned") {
            continue;
        }
        let (Ok(start), Ok(count)) = (f[3].parse::<u32>(), f[4].parse::<u32>()) else { continue };
        if count == 0 || count > 65536 {
            continue;
        }
        let cc = f[1].trim();
        out.push((start, count, json!({
            "rir": f[0],
            "cc": if cc.len() == 2 && cc.bytes().all(|b| b.is_ascii_uppercase()) && cc != "ZZ" { Some(cc) } else { None },
            "date": iso_date(f[5]),
        })));
    }
    out
}

/// RPSL objects (RIR whois dumps): attribute lists, continuation lines folded into the previous value.
pub fn rpsl_objects(text: &str) -> Vec<Vec<(String, String)>> {
    let mut objects = Vec::new();
    let mut current: Vec<(String, String)> = Vec::new();
    for line in text.lines() {
        if line.starts_with('#') || line.starts_with('%') {
            continue;
        }
        if line.trim().is_empty() {
            if !current.is_empty() {
                objects.push(std::mem::take(&mut current));
            }
            continue;
        }
        if line.starts_with([' ', '\t', '+']) {
            if let Some(last) = current.last_mut() {
                let more = line.trim_start_matches('+').trim();
                if !more.is_empty() {
                    last.1.push(' ');
                    last.1.push_str(more);
                }
            }
            continue;
        }
        if let Some((key, value)) = line.split_once(':') {
            current.push((key.trim().to_ascii_lowercase(), value.trim().to_owned()));
        }
    }
    if !current.is_empty() {
        objects.push(current);
    }
    objects
}

/// aut-num descr lines are often a postal address ("No.31,Jin-rong Street"); those are not names.
pub fn address_like(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    let digits = text.bytes().any(|b| b.is_ascii_digit());
    let words = ["street", "road", "avenue", "floor", "building", "district", "suite", "no.", " st.", " rd.", "p.o. box"];
    (digits && (text.contains(',') || words.iter().any(|w| lower.contains(w)))) || lower.starts_with("no.")
}

/// Names from aut-num and organisation objects: ASN -> (as-name, organisation name, first descr).
/// `descr` is free text (often a postal address), so callers prefer other names over it.
pub fn autnum_names(objects: &[Vec<(String, String)>], names: &mut std::collections::HashMap<u32, (String, Option<String>, Option<String>)>) {
    let mut orgs = std::collections::HashMap::new();
    for object in objects {
        if object.first().map(|(k, _)| k.as_str()) == Some("organisation") {
            if let Some((_, name)) = object.iter().find(|(k, _)| k == "org-name") {
                orgs.insert(object[0].1.clone(), name.clone());
            }
        }
    }
    for object in objects {
        let Some((key, value)) = object.first() else { continue };
        if key != "aut-num" {
            continue;
        }
        let Ok(asn) = value.trim_start_matches(['A', 'S', 'a', 's']).parse::<u32>() else { continue };
        let get = |k: &str| object.iter().find(|(key, _)| key == k).map(|(_, v)| v.clone());
        let Some(as_name) = get("as-name") else { continue };
        let org = get("org").and_then(|id| orgs.get(&id).cloned());
        names.insert(asn, (as_name, org, get("descr").filter(|d| !address_like(d))));
    }
}

/// RIPE NCC's list of all ASN names (ftp.ripe.net/ripe/asnames/asn.txt): "15169 GOOGLE - Google LLC, US".
/// Fills ASNs the registry dumps do not name (ARIN, LACNIC, and AFRINIC when its dump is unreachable); the
/// organisation part goes to the descr slot so registry and PeeringDB names keep precedence, and address-like
/// text is dropped.
pub fn asn_names_txt(text: &str, names: &mut std::collections::HashMap<u32, (String, Option<String>, Option<String>)>) -> usize {
    let mut added = 0;
    for line in text.lines() {
        let Some((num, rest)) = line.split_once(' ') else { continue };
        let Ok(asn) = num.parse::<u32>() else { continue };
        if names.contains_key(&asn) {
            continue;
        }
        // Drop the trailing ", CC".
        let body = match rest.rsplit_once(", ") {
            Some((b, cc)) if cc.len() == 2 && cc.bytes().all(|c| c.is_ascii_uppercase()) => b,
            _ => rest,
        };
        let (name, org) = match body.split_once(" - ") {
            Some((n, o)) => (n.trim(), Some(o.trim())),
            None => (body.trim(), None),
        };
        if name.is_empty() || name == "-Reserved AS-" || name.starts_with("-Private") {
            continue;
        }
        let org = org.filter(|o| !o.is_empty() && !address_like(o) && *o != name).map(|o| o.chars().take(120).collect());
        names.insert(asn, (name.chars().take(80).collect(), None, org));
        added += 1;
    }
    added
}

/// Published ranges whose provider documents each address as answering from many places at once, so no city is right:
/// - Cloudflare announces all of its ranges from every location;
/// - AWS Global Accelerator's static addresses "are anycast from the AWS edge network" (docs.aws.amazon.com/global-accelerator/
///   latest/dg/what-is-global-accelerator.html) and are the entries of region GLOBAL (introduction-ip-ranges.html there);
///   its entries of a named region are the edge servers' own addresses;
/// - Google Cloud's global external addresses belong to its global load balancers (docs.cloud.google.com/compute/docs/
///   ip-addresses), which use "a single anycast IP address" (/load-balancing/docs/load-balancing-overview there).
fn anycast_range(provider: &str, region: Option<&str>, services: &[String]) -> bool {
    match (provider, region) {
        ("Cloudflare", _) => true,
        ("AWS", Some("GLOBAL")) => services.iter().any(|s| s == "GLOBALACCELERATOR"),
        ("Google Cloud", Some("global")) => true,
        _ => false,
    }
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
            let value = if anycast_range(&provider, region.as_deref(), &services) {
                json!({"cloud": {"provider": provider, "region": region, "services": services, "anycast": true}})
            } else {
                json!({"cloud": {"provider": provider, "region": region, "services": services}})
            };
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

/// Azure ServiceTags: the regional "AzureCloud.<region>" tags together cover Azure's public ranges by region.
pub fn azure(cloud: &mut CloudRanges, data: &Value) -> usize {
    let mut n = 0;
    for tag in data["values"].as_array().into_iter().flatten() {
        let name = tag["name"].as_str().unwrap_or("");
        let region = tag["properties"]["region"].as_str().unwrap_or("");
        if !name.starts_with("AzureCloud.") || region.is_empty() {
            continue;
        }
        for prefix in tag["properties"]["addressPrefixes"].as_array().into_iter().flatten().filter_map(|v| v.as_str()) {
            cloud.add("Microsoft Azure", prefix, Some(region), None);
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
    fn rpsl_names() {
        let text = "% comment\naut-num: AS64500\nas-name: EXAMPLE-AS\ndescr: Example\norg: ORG-EX1-TEST\n\n\
                    organisation: ORG-EX1-TEST\norg-name: Example\n  Networks Ltd\n\naut-num: AS64501\nas-name: OTHER\ndescr: Other net\n";
        let mut names = std::collections::HashMap::new();
        autnum_names(&rpsl_objects(text), &mut names);
        assert_eq!(names[&64500].0, "EXAMPLE-AS");
        assert_eq!(names[&64500].1.as_deref(), Some("Example Networks Ltd"));
        assert_eq!(names[&64501].1, None);
        assert_eq!(names[&64501].2.as_deref(), Some("Other net"));
    }

    #[test]
    fn address_lines_are_not_names() {
        assert!(address_like("No.31,Jin-rong Street"));
        assert!(address_like("12 Main Road"));
        assert!(!address_like("CHINANET backbone network"));
        assert!(!address_like("Akamai Technologies"));
    }

    #[test]
    fn asn_name_list() {
        let mut names = std::collections::HashMap::new();
        names.insert(3333, ("RIPE-NCC-AS".to_string(), None, None));
        let text = "15169 GOOGLE - Google LLC, US\n3333 OTHER - Other, NL\n4134 CHINANET-BACKBONE - No.31,Jin-rong Street, CN\n37100 SEACOM-AS, MU\n64512 -Private Use AS-, ZZ\n";
        assert_eq!(asn_names_txt(text, &mut names), 3);
        assert_eq!(names[&15169], ("GOOGLE".to_string(), None, Some("Google LLC".to_string())));
        assert_eq!(names[&3333].0, "RIPE-NCC-AS", "registry names win");
        assert_eq!(names[&4134].2, None, "address-like organisations are dropped");
        assert_eq!(names[&37100].0, "SEACOM-AS");
    }

    #[test]
    fn azure_regional_tags() {
        let data = serde_json::json!({"values": [
            {"name": "AzureCloud.eastus", "properties": {"region": "eastus", "addressPrefixes": ["20.42.0.0/17", "2603:1030:210::/47"]}},
            {"name": "AzureCloud", "properties": {"region": "", "addressPrefixes": ["20.0.0.0/8"]}},
            {"name": "Storage.eastus", "properties": {"region": "eastus", "addressPrefixes": ["20.38.98.0/24"]}}
        ]});
        let mut cloud = CloudRanges::default();
        assert_eq!(azure(&mut cloud, &data), 2);
        let (claims, _) = cloud.claims();
        assert_eq!(claims[0].value["cloud"]["region"], "eastus");
    }

    #[test]
    fn global_ranges_are_anycast() {
        let mut cloud = CloudRanges::default();
        aws(&mut cloud, &json!({"prefixes": [
            {"ip_prefix": "75.2.0.0/17", "region": "GLOBAL", "service": "AMAZON"},
            {"ip_prefix": "75.2.0.0/17", "region": "GLOBAL", "service": "GLOBALACCELERATOR"},
            {"ip_prefix": "13.248.96.0/24", "region": "eu-west-1", "service": "GLOBALACCELERATOR"},
            {"ip_prefix": "13.32.0.0/15", "region": "GLOBAL", "service": "CLOUDFRONT"}
        ]}));
        gcp(&mut cloud, &json!({"prefixes": [
            {"ipv4Prefix": "34.120.0.0/16", "service": "Google Cloud", "scope": "global"},
            {"ipv4Prefix": "34.80.0.0/15", "service": "Google Cloud", "scope": "asia-east1"}
        ]}));
        cloud.add("Cloudflare", "104.16.0.0/13", None, None);
        let anycast: Vec<(u128, bool)> = cloud.claims().0.iter()
            .map(|c| (c.keys.start, c.value["cloud"]["anycast"].as_bool() == Some(true))).collect();
        let of = |ip: &str| anycast.iter().find(|c| c.0 == crate::addr::parse_ip(ip).unwrap().1).unwrap().1;
        assert!(of("75.2.0.0"), "accelerator addresses");
        assert!(!of("13.248.96.0"), "an accelerator's edge servers have a place");
        assert!(!of("13.32.0.0"), "each CloudFront location has addresses of its own");
        assert!(of("34.120.0.0"), "global load balancer addresses");
        assert!(!of("34.80.0.0"));
        assert!(of("104.16.0.0"));
    }

    #[test]
    fn delegated_asn_rows() {
        let rows = delegated_asns("arin|US|asn|15169|1|20000330|assigned|x\napnic|JP|asn|173|2|20020801|allocated|y\narin||asn|1000|5|00000000|available|\n");
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[1].0, rows[1].1), (173, 2));
        assert_eq!(rows[0].2["date"], "2000-03-30");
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
