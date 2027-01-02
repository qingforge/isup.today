//! ipdb — build, inspect and verify isup.today IP database files.
//!
//!   ipdb build   --src DIR --asn-types FILE --out FILE --stats FILE [--cloud-regions FILE] [--anycast FILE] [--open-data] [--block BYTES]
//!   ipdb discover --src DIR
//!   ipdb lookup  FILE IP|ASn...
//!   ipdb verify  FILE --golden FILE --stats FILE [--previous FILE] [--max-bytes N] [--probes FILE]
//!   ipdb fixture DIR
//!
//! Source directory layout (pipeline/fetch-light.sh writes it): the files listed in SOURCES, `vrps.json`,
//! `rib/*` (one or more MRT RIB dumps, gzip or bzip2) and optionally the whois dumps and PeeringDB list.

use anyhow::{bail, ensure, Context, Result};
use flate2::read::MultiGzDecoder;
use ipdb::format::{self, Reader, DEFAULT_BLOCK};
use ipdb::routing::{self, Route, Rov};
use ipdb::geo::GeoData;
use ipdb::{asn_json, assemble, lookup_json, path, sources, AsnData, Claims, Routing};
use std::io::BufReader;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("build") => build(&args[1..]),
        Some("lookup") => lookup(&args[1..]),
        Some("verify") => verify(&args[1..]),
        Some("fixture") => fixture(&args[1..]),
        Some("discover") => discover(&args[1..]),
        _ => bail!("usage: ipdb build|lookup|verify|fixture …"),
    }
}

fn option(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}
fn required(args: &[String], name: &str) -> Result<String> {
    option(args, name).with_context(|| format!("missing {name}"))
}

struct Source {
    name: &'static str,
    file: &'static str,
    license: &'static str,
    required: bool,
}

const fn req(name: &'static str, file: &'static str, license: &'static str) -> Source {
    Source { name, file, license, required: true }
}
const fn opt(name: &'static str, file: &'static str, license: &'static str) -> Source {
    Source { name, file, license, required: false }
}

// A missing required file fails the build so a partial database is never published. Optional sources only add names,
// except IP2Location and IPinfo, which are optional only for forks without their tokens (pipeline/fetch-light.sh).
const SOURCES: &[Source] = &[
    req("iana-ipv4-special", "iana-ipv4-special-registry.csv", "IANA, public"),
    req("iana-ipv6-special", "iana-ipv6-special-registry.csv", "IANA, public"),
    req("delegated-afrinic", "delegated-afrinic-extended-latest", "AFRINIC statistics, public"),
    req("delegated-apnic", "delegated-apnic-extended-latest", "APNIC statistics, public"),
    req("delegated-arin", "delegated-arin-extended-latest", "ARIN statistics, public"),
    req("delegated-lacnic", "delegated-lacnic-extended-latest", "LACNIC statistics, public"),
    req("delegated-ripencc", "delegated-ripencc-extended-latest", "RIPE NCC statistics, public"),
    req("aws-ip-ranges", "aws-ip-ranges.json", "AWS published ranges"),
    req("gcp-cloud", "gcp-cloud.json", "Google published ranges"),
    req("oracle-public-ip-ranges", "oracle-public-ip-ranges.json", "Oracle published ranges"),
    req("cloudflare-ips-v4", "cloudflare-ips-v4.txt", "Cloudflare published ranges"),
    req("cloudflare-ips-v6", "cloudflare-ips-v6.txt", "Cloudflare published ranges"),
    req("fastly-public-ip-list", "fastly-public-ip-list.json", "Fastly published ranges"),
    req("rpki-vrps", "vrps.json", "rpki-client validated ROA payloads, public"),
    opt("ripe-aut-num", "ripe.db.aut-num.gz", "RIPE Database Terms and Conditions"),
    opt("ripe-organisation", "ripe.db.organisation.gz", "RIPE Database Terms and Conditions"),
    opt("apnic-aut-num", "apnic.db.aut-num.gz", "APNIC whois terms of use"),
    opt("apnic-organisation", "apnic.db.organisation.gz", "APNIC whois terms of use"),
    opt("afrinic-db", "afrinic.db.gz", "AFRINIC whois terms of use"),
    opt("peeringdb-net", "peeringdb-net.json", "PeeringDB Acceptable Use Policy"),
    opt("ripe-asnames", "asn-names.txt", "RIPE NCC list of AS names, public"),
    opt("azure-service-tags", "azure-service-tags.json", "Microsoft Azure Service Tags (public)"),
    req("dbip-city-lite", "dbip-city-lite.csv.gz", "CC BY 4.0, IP Geolocation by DB-IP (https://db-ip.com)"),
    opt("ip2location-lite-db11", "ip2location-lite-db11.csv", "CC BY-SA 4.0, IP2Location LITE (https://lite.ip2location.com)"),
    opt("ipinfo-lite", "ipinfo-lite.csv.gz", "CC BY-SA 4.0, IPinfo Lite (https://ipinfo.io)"),
    opt("geofeed-starlink", "geofeed-starlink.csv", "Starlink geofeed (RFC 8805)"),
    opt("geofeed-digitalocean", "geofeed-digitalocean.csv", "DigitalOcean geofeed (RFC 8805)"),
    opt("geofeed-linode", "geofeed-linode.csv", "Akamai Linode geofeed (RFC 8805)"),
    opt("geofeed-apple-private-relay", "geofeed-apple-private-relay.csv", "Apple iCloud Private Relay egress ranges"),
];

/// Reads the geolocation sources; the city database is required, the rest are added when present.
/// Feed reputation from measured samples: Beta(2,1) prior updated with passes and failures. Returns
/// Some(true) for trusted, Some(false) for distrusted and None while provisional.
pub fn reputation(pass: u64, fail: u64) -> Option<bool> {
    let n = (pass + fail) as f64;
    let mean = (2.0 + pass as f64) / (3.0 + n);
    let lower = mean - 1.2816 * (mean * (1.0 - mean) / (n + 3.0)).sqrt();
    if n >= 3.0 && lower >= 0.8 {
        Some(true)
    } else if n >= 5.0 && mean < 0.5 {
        Some(false)
    } else {
        None
    }
}

fn parse_range(start: &str, end: &str) -> Option<(ipdb::addr::Family, u128, u128)> {
    let (fa, a) = ipdb::addr::parse_ip(start)?;
    let (fb, b) = ipdb::addr::parse_ip(end)?;
    (fa == fb && a <= b).then_some((fa, a, b))
}

/// Whois-discovered geofeeds (`ipdb discover` + geofeed-crawl.mjs): each crawled feed restricted to its scope.
fn load_whois_geofeeds(src: &Path, geo: &mut GeoData, feedback: &Value) -> Result<Value> {
    let (Ok(feeds), Ok(index)) = (std::fs::read_to_string(src.join("geofeeds.json")), std::fs::read_to_string(src.join("geofeed-index.json"))) else {
        return Ok(json!({"feeds": 0}));
    };
    let feeds: Value = serde_json::from_str(&feeds)?;
    let index: Value = serde_json::from_str(&index)?;
    let mut trust: HashMap<String, Option<bool>> = HashMap::new();
    for row in feedback["reputation"].as_array().into_iter().flatten() {
        if let Some(feed) = row["feed"].as_str() {
            trust.insert(feed.to_owned(), reputation(row["pass"].as_u64().unwrap_or(0), row["fail"].as_u64().unwrap_or(0)));
        }
    }
    let (mut used, mut entries, mut trusted, mut distrusted) = (0u64, 0u64, 0u64, 0u64);
    for feed in feeds.as_array().into_iter().flatten() {
        let Some(url) = feed["url"].as_str() else { continue };
        let Some(file) = index[url].as_str() else { continue };
        let host = url.split('/').nth(2).unwrap_or("whois").to_owned();
        let state = trust.get(&host).copied().flatten();
        if state == Some(false) {
            distrusted += 1;
            continue;
        }
        let mut scope: Vec<(ipdb::addr::Family, u128, u128)> = feed["ranges"].as_array().into_iter().flatten()
            .filter_map(|r| parse_range(r[0].as_str()?, r[1].as_str()?)).collect();
        scope.sort();
        let Ok(handle) = std::fs::File::open(file) else { continue };
        entries += geo.geofeed_scoped(&host, BufReader::new(handle), Some(&scope), state != Some(true))?;
        used += 1;
        if state == Some(true) {
            trusted += 1;
        }
    }
    Ok(json!({"feeds": used, "entries": entries, "trusted": trusted, "distrusted": distrusted}))
}

fn load_geo(src: &Path, cloud_regions: Option<&Path>, anycast: Option<&Path>) -> Result<GeoData> {
    let mut geo = GeoData::default();
    if let Some(path) = cloud_regions {
        let table: Value = serde_json::from_str(&std::fs::read_to_string(path).context("reading cloud regions")?)?;
        for (provider, regions) in table.as_object().into_iter().flatten().filter(|(k, _)| !k.starts_with('_')) {
            for (region, site) in regions.as_object().into_iter().flatten() {
                if let (Some(city), Some(cc), Some(lat), Some(lon)) = (site[0].as_str(), site[1].as_str(), site[2].as_f64(), site[3].as_f64()) {
                    geo.cloud_regions.insert((provider.clone(), region.clone()), ipdb::geo::CloudSite { city: city.into(), cc: cc.into(), lat, lon });
                }
            }
        }
    }
    if let Ok(text) = std::fs::read_to_string(src.join("cn-provinces.json")) {
        let rows: Value = serde_json::from_str(&text)?;
        let list: Vec<(ipdb::addr::Family, u128, u128, &str)> = rows.as_array().into_iter().flatten().filter_map(|r| {
            let (f, a, b) = parse_range(r[0].as_str()?, r[1].as_str()?)?;
            Some((f, a, b, ipdb::whois::province_name(r[2].as_str()?)?))
        }).collect();
        geo.provinces(&list);
    }
    let gz = |name: &str| -> Result<BufReader<MultiGzDecoder<std::fs::File>>> { Ok(BufReader::new(MultiGzDecoder::new(std::fs::File::open(src.join(name))?))) };
    geo.dbip(gz("dbip-city-lite.csv.gz")?)?;
    ensure!(geo.rows[ipdb::geo::DBIP] > 1_000_000, "DB-IP has only {} rows", geo.rows[ipdb::geo::DBIP]);
    if src.join("ip2location-lite-db11.csv").exists() {
        geo.ip2location(BufReader::new(std::fs::File::open(src.join("ip2location-lite-db11.csv"))?))?;
        ensure!(geo.rows[ipdb::geo::I2L] > 1_000_000, "IP2Location has only {} rows", geo.rows[ipdb::geo::I2L]);
    }
    if src.join("ipinfo-lite.csv.gz").exists() {
        geo.ipinfo(gz("ipinfo-lite.csv.gz")?)?;
    }
    let measured = src.join("feedback-loop.json");
    let feedback: Value = if measured.exists() { serde_json::from_str(&std::fs::read_to_string(measured)?)? } else { Value::Null };
    geo.recently_checked = feedback["recentFeeds"].as_array().into_iter().flatten().filter_map(|f| f.as_str().map(str::to_owned)).collect();
    geo.adjustments = ipdb::geo::adjustments(&feedback);
    if let Some(path) = anycast {
        let table: Value = serde_json::from_str(&std::fs::read_to_string(path).context("reading anycast services")?)?;
        geo.adjustments.extend(ipdb::geo::documented_anycast(&table).context("malformed anycast services")?);
    }
    let whois_feeds = load_whois_geofeeds(src, &mut geo, &feedback)?;
    eprintln!("whois geofeeds: {whois_feeds}");
    for name in ["starlink", "digitalocean", "linode", "apple-private-relay"] {
        let p = src.join(format!("geofeed-{name}.csv"));
        if p.exists() {
            geo.geofeed(name, BufReader::new(std::fs::File::open(p)?))?;
        }
    }
    Ok(geo)
}

fn read(dir: &Path, file: &str) -> Result<String> {
    std::fs::read_to_string(dir.join(file)).with_context(|| format!("reading source {file}"))
}

/// Whois dumps mix UTF-8 with older Latin-1 objects; invalid sequences become U+FFFD instead of failing the build.
fn read_gz(path: &Path) -> Result<String> {
    let mut bytes = Vec::new();
    MultiGzDecoder::new(std::fs::File::open(path)?).read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn now() -> u32 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as u32).unwrap_or(0)
}

fn digest(path: &Path) -> Result<(u64, String)> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let bytes = std::io::copy(&mut file, &mut hasher)?;
    Ok((bytes, format!("{:x}", hasher.finalize())))
}

fn load_asn_data(src: &Path, asn_types: &Path, delegated_texts: &[String]) -> Result<(AsnData, Value)> {
    let mut data = AsnData::default();
    for text in delegated_texts {
        data.delegated.extend(sources::delegated_asns(text));
    }
    let mut counts = BTreeMap::new();
    for files in [&["ripe.db.aut-num.gz", "ripe.db.organisation.gz"][..], &["apnic.db.aut-num.gz", "apnic.db.organisation.gz"], &["afrinic.db.gz"]] {
        let mut objects = Vec::new();
        for file in files {
            let p = src.join(file);
            if p.exists() {
                objects.extend(sources::rpsl_objects(&read_gz(&p).with_context(|| format!("reading {file}"))?));
            }
        }
        let before = data.names.len();
        sources::autnum_names(&objects, &mut data.names);
        counts.insert(files[0], data.names.len() - before);
    }
    let asn_list = src.join("asn-names.txt");
    if asn_list.exists() {
        let added = sources::asn_names_txt(&std::fs::read_to_string(asn_list)?, &mut data.names);
        counts.insert("asn-names.txt", added);
    }
    let pdb = src.join("peeringdb-net.json");
    if pdb.exists() {
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&pdb)?)?;
        for net in v["data"].as_array().into_iter().flatten() {
            if let (Some(asn), Some(name)) = (net["asn"].as_u64(), net["name"].as_str()) {
                let info = net["info_type"].as_str().filter(|s| !s.is_empty()).map(str::to_owned);
                data.peeringdb.insert(asn as u32, (name.to_owned(), info));
            }
        }
        counts.insert("peeringdb", data.peeringdb.len());
    }
    let types: Value = serde_json::from_str(&std::fs::read_to_string(asn_types).context("reading ASN types")?)?;
    for (class, label) in [("hosting", "hosting"), ("isp", "isp")] {
        for asn in types[class].as_array().into_iter().flatten().filter_map(Value::as_u64) {
            data.classes.insert(asn as u32, label);
        }
    }
    counts.insert("classified", data.classes.len());
    Ok((data, json!(counts)))
}

fn build(args: &[String]) -> Result<()> {
    let started = Instant::now();
    let src = PathBuf::from(required(args, "--src")?);
    let out = PathBuf::from(required(args, "--out")?);
    let stats_path = PathBuf::from(required(args, "--stats")?);
    let asn_types = PathBuf::from(required(args, "--asn-types")?);
    let block: usize = option(args, "--block").map(|b| b.parse()).transpose()?.unwrap_or(DEFAULT_BLOCK);
    let open_data = args.iter().any(|a| a == "--open-data");

    let mut source_stats = Vec::new();
    for source in SOURCES {
        let p = src.join(source.file);
        if !p.exists() {
            ensure!(!source.required, "missing required source {}", source.file);
            eprintln!("optional source {} not present", source.file);
            continue;
        }
        let (bytes, sha256) = digest(&p)?;
        ensure!(bytes > 0, "source {} is empty", source.file);
        source_stats.push(json!({"name": source.name, "bytes": bytes, "license": source.license, "sha256": sha256}));
    }
    let mut ribs: Vec<PathBuf> = std::fs::read_dir(src.join("rib")).context("reading rib/")?.filter_map(|e| e.ok().map(|e| e.path())).collect();
    ribs.sort();
    ensure!(!ribs.is_empty(), "no RIB dumps in rib/");
    for rib in &ribs {
        let (bytes, sha256) = digest(rib)?;
        let name = rib.file_name().unwrap().to_string_lossy().to_string();
        source_stats.push(json!({"name": format!("rib-{name}"), "bytes": bytes, "license": "RIPE RIS / RouteViews, public", "sha256": sha256}));
    }

    // RIBs parse in parallel with the rest of the source handling.
    let rib_paths: Vec<String> = ribs.iter().map(|p| p.to_string_lossy().to_string()).collect();
    let geo_src = src.clone();
    let cloud_regions = option(args, "--cloud-regions").map(PathBuf::from);
    let anycast = option(args, "--anycast").map(PathBuf::from);
    let geo_handle = std::thread::spawn(move || load_geo(&geo_src, cloud_regions.as_deref(), anycast.as_deref()));
    let rib_handle = std::thread::spawn(move || -> Result<Vec<routing::RibAgg>> {
        std::thread::scope(|s| {
            let handles: Vec<_> = rib_paths.iter().map(|p| s.spawn(move || routing::parse_rib(p))).collect();
            handles.into_iter().map(|h| h.join().expect("RIB thread panicked")).collect()
        })
    });

    let mut claims = Claims::default();
    for file in ["iana-ipv4-special-registry.csv", "iana-ipv6-special-registry.csv"] {
        let parsed = sources::iana_special(&read(&src, file)?);
        ensure!(!parsed.is_empty(), "{file} has no prefixes");
        claims.registry.extend(parsed);
    }
    let mut delegated_counts = BTreeMap::new();
    let mut delegated_texts = Vec::new();
    for rir in ["afrinic", "apnic", "arin", "lacnic", "ripencc"] {
        let file = format!("delegated-{rir}-extended-latest");
        let text = read(&src, &file)?;
        let parsed = sources::delegated(&text)?;
        ensure!(parsed.len() > 1000, "{file} has only {} address rows", parsed.len());
        delegated_counts.insert(rir, parsed.len());
        claims.registry.extend(parsed);
        delegated_texts.push(text);
    }

    let mut cloud = sources::CloudRanges::default();
    let json_file = |file: &str| -> Result<Value> { Ok(serde_json::from_str(&read(&src, file)?)?) };
    let mut cloud_counts = BTreeMap::new();
    cloud_counts.insert("AWS", sources::aws(&mut cloud, &json_file("aws-ip-ranges.json")?));
    cloud_counts.insert("Google Cloud", sources::gcp(&mut cloud, &json_file("gcp-cloud.json")?));
    cloud_counts.insert("Oracle Cloud", sources::oracle(&mut cloud, &json_file("oracle-public-ip-ranges.json")?));
    cloud_counts.insert("Fastly", sources::fastly(&mut cloud, &json_file("fastly-public-ip-list.json")?));
    if src.join("azure-service-tags.json").exists() {
        cloud_counts.insert("Microsoft Azure", sources::azure(&mut cloud, &json_file("azure-service-tags.json")?));
    }
    let cf = sources::plain_list(&mut cloud, "Cloudflare", &read(&src, "cloudflare-ips-v4.txt")?)
        + sources::plain_list(&mut cloud, "Cloudflare", &read(&src, "cloudflare-ips-v6.txt")?);
    cloud_counts.insert("Cloudflare", cf);
    for (provider, count) in &cloud_counts {
        ensure!(*count > 0, "no ranges parsed for {provider}");
    }
    let (cloud_claims, samples) = cloud.claims();
    claims.attributes.extend(cloud_claims);

    let vrps = routing::Vrps::from_json(&json_file("vrps.json")?);
    ensure!(vrps.count > 100_000, "only {} VRPs", vrps.count);
    let (asns, asn_sources) = load_asn_data(&src, &asn_types, &delegated_texts)?;

    let parts = rib_handle.join().expect("RIB thread panicked")?;
    let mut rib_stats = Vec::new();
    for (path, part) in ribs.iter().zip(&parts) {
        rib_stats.push(json!({"file": path.file_name().unwrap().to_string_lossy(), "elements": part.elements,
            "peers": part.peers.len(), "prefixes": part.prefixes.len()}));
    }
    let (v4, v6, full4, full6) = routing::route_tables(routing::merge(parts), &vrps);
    ensure!(v4.len() > 500_000 && v6.len() > 100_000, "routing table too small: {} IPv4 / {} IPv6", v4.len(), v6.len());

    let geo = geo_handle.join().expect("geo thread panicked")?;
    let created = now();
    let assembled = assemble(claims, Routing { v4, v6 }, geo, &asns, open_data, created, block)?;
    let built = format::write(assembled.inputs)?;
    std::fs::write(&out, &built.bytes)?;
    std::fs::write(src.join("geo-queue.json"), serde_json::to_string(&assembled.samples)?)?;

    let mut stats = assembled.stats;
    stats["geoSamplesQueued"] = json!(assembled.samples.len());
    let extra = json!({
        "format": format::FORMAT, "buildId": built.build_id, "createdUnix": created, "bytes": built.bytes.len(),
        "indexRegionLen": built.index_region_len, "openData": open_data, "blockBytes": block,
        "delegatedRows": delegated_counts, "cloudRanges": cloud_counts, "cloudSamples": samples,
        "ribs": rib_stats, "fullTablePeers": {"v4": full4, "v6": full6}, "vrps": vrps.count, "aspas": vrps.aspas,
        "asnNameSources": asn_sources, "buildSeconds": started.elapsed().as_secs(), "sources": source_stats,
    });
    for (k, v) in extra.as_object().unwrap() {
        stats[k] = v.clone();
    }
    std::fs::write(&stats_path, serde_json::to_string_pretty(&stats)?)?;
    eprintln!("built {} ({} bytes) in {}s", out.display(), built.bytes.len(), started.elapsed().as_secs());
    Ok(())
}

/// Whois dumps present in the source directory, with whether to scan them for Chinese province netnames.
const WHOIS_DUMPS: [(&str, bool); 4] =
    [("ripe.db.inetnum.gz", false), ("ripe.db.inet6num.gz", false), ("apnic.db.inetnum.gz", true), ("apnic.db.inet6num.gz", true)];

fn merge_ranges(mut ranges: Vec<ipdb::whois::Range>) -> Vec<ipdb::whois::Range> {
    ranges.sort();
    let mut out: Vec<ipdb::whois::Range> = Vec::with_capacity(ranges.len());
    for r in ranges {
        match out.last_mut() {
            Some(last) if last.family == r.family && r.start <= last.end.saturating_add(1) => last.end = last.end.max(r.end),
            _ => out.push(r),
        }
    }
    out
}

/// ipdb discover --src DIR: writes DIR/geofeeds.json (geofeed URL -> merged scope ranges) for the crawler and
/// DIR/cn-provinces.json (ranges whose Chinese carrier netname names a province) for the build.
fn discover(args: &[String]) -> Result<()> {
    let src = PathBuf::from(required(args, "--src")?);
    let started = Instant::now();
    let mut d = ipdb::whois::Discovery::default();
    for (file, provinces) in WHOIS_DUMPS {
        let p = src.join(file);
        if p.exists() {
            d.read(BufReader::new(MultiGzDecoder::new(std::fs::File::open(&p)?)), provinces)?;
        } else {
            eprintln!("whois dump {file} not present");
        }
    }
    let text = |f: ipdb::addr::Family, v: u128| ipdb::addr::format_ip(f, v);
    let feeds: Vec<Value> = d.feeds.into_iter().map(|(url, ranges)| {
        let ranges: Vec<Value> = merge_ranges(ranges).into_iter().map(|r| json!([text(r.family, r.start), text(r.family, r.end)])).collect();
        json!({"url": url, "ranges": ranges})
    }).collect();
    let provinces: Vec<Value> = d.provinces.iter().map(|(r, code)| json!([text(r.family, r.start), text(r.family, r.end), code])).collect();
    std::fs::write(src.join("geofeeds.json"), serde_json::to_string(&feeds)?)?;
    std::fs::write(src.join("cn-provinces.json"), serde_json::to_string(&provinces)?)?;
    eprintln!("discovered {} geofeed URLs and {} province ranges in {} objects ({}s)", feeds.len(), provinces.len(), d.objects, started.elapsed().as_secs());
    Ok(())
}

fn query(reader: &Reader, item: &str) -> Result<Value> {
    if let Some(n) = item.strip_prefix("AS").or_else(|| item.strip_prefix("as")) {
        return asn_json(reader, n.parse()?);
    }
    lookup_json(reader, item)
}

fn lookup(args: &[String]) -> Result<()> {
    let file = args.first().context("usage: ipdb lookup FILE IP|ASn...")?;
    let bytes = std::fs::read(file)?;
    let reader = Reader::open(&bytes)?;
    for item in &args[1..] {
        println!("{}", query(&reader, item)?);
    }
    Ok(())
}

fn verify(args: &[String]) -> Result<()> {
    let file = args.first().context("usage: ipdb verify FILE --golden FILE --stats FILE")?;
    let bytes = std::fs::read(file)?;
    let reader = Reader::open(&bytes)?;
    let golden: Value = serde_json::from_str(&std::fs::read_to_string(required(args, "--golden")?)?)?;
    let stats: Value = serde_json::from_str(&std::fs::read_to_string(required(args, "--stats")?)?)?;
    let max_bytes: u64 = option(args, "--max-bytes").map(|v| v.parse()).transpose()?.unwrap_or(300 << 20);
    let mut failures = Vec::new();

    if bytes.len() as u64 > max_bytes {
        failures.push(format!("file is {} bytes, over the {} byte budget", bytes.len(), max_bytes));
    }
    if stats["indexRegionLen"].as_u64().unwrap_or(u64::MAX) > 1 << 20 {
        failures.push("index region is over 1 MiB".into());
    }
    for case in golden.as_array().context("golden file must be an array")? {
        let item = case["ip"].as_str().or_else(|| case["query"].as_str()).context("golden case without ip or query")?;
        let result = query(&reader, item)?;
        for (dotted, expected) in case["expect"].as_object().context("golden case without expect")? {
            let actual = path(&result, dotted);
            if actual != expected {
                failures.push(format!("{item}: {dotted} is {actual}, expected {expected}"));
            }
        }
    }
    for (provider, ips) in stats["cloudSamples"].as_object().into_iter().flatten() {
        for ip in ips.as_array().into_iter().flatten().filter_map(Value::as_str) {
            let result = lookup_json(&reader, ip)?;
            if path(&result, "network.cloud.provider") != &json!(provider) {
                failures.push(format!("{ip}: expected cloud provider {provider}, got {}", result["network"]));
            }
        }
    }
    // Quality against RIPE Atlas probe positions, written into the stats (and so into the manifest).
    if let Some(probes) = option(args, "--probes").filter(|p| Path::new(p).exists()) {
        let quality = geo_quality(&reader, &std::fs::read_to_string(probes)?)?;
        eprintln!("geo quality: {quality}");
        let checked = quality["countryChecked"].as_u64().unwrap_or(0);
        let accuracy = quality["countryAccuracy"].as_f64().unwrap_or(0.0);
        if checked >= 500 && accuracy < 0.85 {
            failures.push(format!("country accuracy {accuracy:.3} on {checked} Atlas probes is below 0.85"));
        }
        let mut updated = stats.clone();
        updated["quality"] = quality;
        std::fs::write(required(args, "--stats")?, serde_json::to_string_pretty(&updated)?)?;
    }
    if let Some(previous) = option(args, "--previous").filter(|p| Path::new(p).exists()) {
        let previous: Value = serde_json::from_str(&std::fs::read_to_string(previous)?)?;
        // Interval counts are only comparable between builds with the same layers (older builds recorded none).
        let same_layers = previous["layers"].is_array() && previous["layers"] == stats["layers"];
        for key in ["v4Intervals", "v6Intervals", "registryEntries", "attributeEntries", "v4Routes", "v6Routes", "asns"] {
            if key.ends_with("Intervals") && !same_layers {
                continue;
            }
            let (now, before) = (stats[key].as_f64().unwrap_or(0.0), previous[key].as_f64().unwrap_or(0.0));
            if before > 0.0 && (now < before * 0.8 || now > before * 1.25) {
                failures.push(format!("{key} changed from {before} to {now}, outside the -20%/+25% guard"));
            }
        }
    }
    if failures.is_empty() {
        eprintln!("verify ok: {} golden cases", golden.as_array().map_or(0, |a| a.len()));
        Ok(())
    } else {
        for failure in &failures {
            eprintln!("FAIL {failure}");
        }
        bail!("{} verification failure(s)", failures.len())
    }
}

fn haversine_km(a: (f64, f64), b: (f64, f64)) -> f64 {
    let (la1, lo1, la2, lo2) = (a.0.to_radians(), a.1.to_radians(), b.0.to_radians(), b.1.to_radians());
    let h = ((la2 - la1) / 2.0).sin().powi(2) + la1.cos() * la2.cos() * ((lo2 - lo1) / 2.0).sin().powi(2);
    6371.0 * 2.0 * h.sqrt().asin()
}

/// Compares the geo layer with RIPE Atlas probes (one JSON object per line: address_v4, country_code, geometry).
/// Probe positions are set by their hosts, so this is an estimate of accuracy, not an exact score.
fn geo_quality(reader: &Reader, probes: &str) -> Result<Value> {
    let (mut checked, mut correct, mut errors) = (0u64, 0u64, Vec::new());
    let mut by_rule: BTreeMap<String, (u64, u64, Vec<f64>)> = BTreeMap::new();
    for line in probes.lines() {
        let Ok(p) = serde_json::from_str::<Value>(line) else { continue };
        let (Some(ip), Some(cc)) = (p["address_v4"].as_str(), p["country_code"].as_str()) else { continue };
        let coords = p["geometry"]["coordinates"].as_array().and_then(|c| Some((c.get(1)?.as_f64()?, c.first()?.as_f64()?)));
        let Ok(result) = lookup_json(reader, ip) else { continue };
        let geo = &result["geo"];
        let Some(got) = geo["cc"].as_str() else { continue };
        let rule = geo["rule"].as_str().unwrap_or("").to_owned();
        let entry = by_rule.entry(rule).or_default();
        checked += 1;
        entry.0 += 1;
        if got.eq_ignore_ascii_case(cc) {
            correct += 1;
            entry.1 += 1;
        }
        if let (Some(truth), Some(lat), Some(lon)) = (coords, geo["lat"].as_f64(), geo["lon"].as_f64()) {
            if geo["level"] == "city" {
                let d = haversine_km(truth, (lat, lon));
                errors.push(d);
                entry.2.push(d);
            }
        }
    }
    let median = |v: &mut Vec<f64>| -> Option<f64> {
        if v.is_empty() { return None; }
        v.sort_by(|a, b| a.partial_cmp(b).unwrap());
        Some((v[v.len() / 2] * 10.0).round() / 10.0)
    };
    let within = |v: &[f64], km: f64| if v.is_empty() { None } else { Some(((v.iter().filter(|&&d| d <= km).count() as f64 / v.len() as f64) * 1000.0).round() / 1000.0) };
    let (w25, w100) = (within(&errors, 25.0), within(&errors, 100.0));
    let rules: BTreeMap<String, Value> = by_rule.into_iter().map(|(rule, (n, ok, mut e))| {
        let w = within(&e, 100.0);
        (rule, json!({"probes": n, "countryAccuracy": (ok as f64 / n.max(1) as f64 * 1000.0).round() / 1000.0,
            "cityMedianKm": median(&mut e), "cityWithin100Km": w}))
    }).collect();
    Ok(json!({
        "source": "RIPE Atlas connected probes (IPv4)", "countryChecked": checked,
        "countryAccuracy": (correct as f64 / checked.max(1) as f64 * 1000.0).round() / 1000.0,
        "cityChecked": errors.len(), "cityMedianKm": median(&mut errors), "cityWithin25Km": w25, "cityWithin100Km": w100,
        "byRule": rules,
    }))
}

/// Writes a small database with tiny blocks (several per section) plus the expected lookups, for the JS tests.
fn fixture(args: &[String]) -> Result<()> {
    let dir = PathBuf::from(args.first().context("usage: ipdb fixture DIR")?);
    let iana = "Address Block,Name,RFC,Allocation Date,Termination Date,Source,Destination,Forwardable,Globally Reachable,Reserved-by-Protocol\n\
                10.0.0.0/8,Private-Use,[RFC1918],1996-02,N/A,True,True,True,False,False\n\
                2001:db8::/32,Documentation,[RFC3849],2004-07,N/A,False,False,False,False,False\n";
    let mut delegated = String::from("2|test|20261127|0|19700101|20261127|+0000\n");
    // Many small rows so the interval sections span several blocks.
    for i in 0..200u32 {
        delegated.push_str(&format!("arin|US|ipv4|8.{}.0.0|65536|19921201|allocated|o{}\n", i, i % 7));
        delegated.push_str(&format!("ripencc|DE|ipv6|2a00:{:x}::|32|20051010|allocated|r{}\n", 0x1000 + i, i % 5));
    }
    delegated.push_str("apnic|AU|ipv4|1.1.1.0|256|20110811|assigned|A1\n");
    delegated.push_str("arin|US|asn|15169|1|20000330|assigned|x\napnic|AU|asn|13335|1|20100714|assigned|y\n");
    let mut claims = Claims::default();
    claims.registry.extend(sources::iana_special(iana));
    claims.registry.extend(sources::delegated(&delegated)?);
    let mut cloud = sources::CloudRanges::default();
    cloud.add("AWS", "8.5.0.0/16", Some("us-east-1"), Some("EC2"));
    cloud.add("AWS", "8.5.7.0/24", Some("us-east-1"), Some("S3"));
    cloud.add("Cloudflare", "1.1.1.0/24", None, None);
    cloud.add("Google Cloud", "2a00:1001::/48", Some("europe-west3"), Some("Google Cloud"));
    claims.attributes.extend(cloud.claims().0);

    let mut asns = AsnData { delegated: sources::delegated_asns(&delegated), ..Default::default() };
    asns.names.insert(15169, ("GOOGLE".into(), Some("Google LLC".into()), None));
    asns.peeringdb.insert(13335, ("Cloudflare".into(), Some("Content".into())));
    asns.classes = HashMap::from([(15169, "hosting"), (13335, "hosting")]);
    let route = |text: &str, origins: Vec<(u32, u32, Rov)>, upstreams: Vec<u32>| {
        let (family, start, _, len) = ipdb::addr::cidr(text).unwrap();
        Route { prefix: routing::Prefix { family, start, len }, flags: 0, visibility: 950, parent: 0, subtree_end: 0, origins, upstreams }
    };
    let mut v4 = vec![route("1.1.1.0/24", vec![(13335, 90, Rov::Valid)], vec![174, 3356])];
    for i in 0..150u32 {
        v4.push(route(&format!("8.{i}.0.0/16"), vec![(15169, 80, Rov::Valid)], vec![3356]));
    }
    v4.push(route("8.5.7.0/24", vec![(15169, 50, Rov::Valid), (64500, 30, Rov::Invalid)], vec![3356, 174]));
    v4.push(route("8.0.0.0/8", vec![(3356, 90, Rov::NotFound)], vec![]));
    // A run of 25 routes with the same start, longer than one block, for exact-match lookups across blocks.
    for len in 8..=32u8 {
        v4.push(route(&format!("9.0.0.0/{len}"), vec![(64497, 10, Rov::NotFound)], vec![]));
    }
    let mut v6 = vec![route("2a00:1001::/32", vec![(15169, 70, Rov::NotFound)], vec![6939]), route("2a00:1001::/48", vec![(13335, 20, Rov::Valid)], vec![6939])];
    for r in v4.iter_mut().chain(v6.iter_mut()) {
        if r.origins.len() > 1 { r.flags |= routing::FLAG_MOAS | routing::FLAG_ROV_INVALID; }
    }
    v4.sort_by_key(|r| r.prefix);
    v6.sort_by_key(|r| r.prefix);
    routing::link(&mut v4);
    routing::link(&mut v6);

    let mut geo = GeoData::default();
    geo.dbip("8.0.0.0,8.4.255.255,NA,US,Virginia,Ashburn,39.04,-77.49\n8.5.0.0,8.5.255.255,NA,US,Virginia,Ashburn,39.04,-77.49\n1.1.1.0,1.1.1.255,OC,AU,Queensland,Brisbane,-27.47,153.02\n2a00:1001::,2a00:1001:ffff:ffff:ffff:ffff:ffff:ffff,EU,DE,Hesse,Frankfurt,50.11,8.68\n".as_bytes())?;
    geo.ip2location("\"281470815961088\",\"281470816026623\",\"US\",\"United States\",\"Virginia\",\"Ashburn\",\"39.05\",\"-77.48\",\"20147\",\"-05:00\"\n".as_bytes())?;
    geo.ipinfo("network,country,country_code,continent,continent_code,asn,as_name,as_domain\n8.0.0.0/8,United States,US,North America,NA,AS3356,Level 3,lumen.com\n".as_bytes())?;
    geo.geofeed("example", "8.5.7.0/24,US,US-NY,New York,\n".as_bytes())?;
    let assembled = assemble(claims, Routing { v4, v6 }, geo, &asns, true, 1_800_000_000, 512)?;
    let built = format::write(assembled.inputs)?;
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join("ipdb-mini.bin"), &built.bytes)?;
    let reader = Reader::open(&built.bytes)?;
    let ips = [
        "0.0.0.0", "1.1.1.1", "1.1.0.255", "8.0.0.0", "8.5.0.1", "8.5.7.9", "8.5.8.0", "8.149.255.255", "8.150.0.0",
        "8.199.255.255", "8.200.0.0", "10.20.30.40", "255.255.255.255", "::", "2001:db8::1", "2a00:1000::1",
        "2a00:1001::5", "2a00:1001:0:1::1", "2a00:1001:1::1", "2a00:10c7:ffff::1", "2a00:10c8::", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    ];
    let expect: Vec<Value> = ips.iter().map(|ip| lookup_json(&reader, ip)).collect::<Result<_>>()?;
    let asn_expect: Vec<Value> = [15169u32, 13335, 3356, 64500, 1].iter().map(|a| Ok(json!({"asn": a, "info": asn_json(&reader, *a)?}))).collect::<Result<_>>()?;
    let doc = json!({"indexRegionLen": built.index_region_len, "bytes": built.bytes.len(), "lookups": expect, "asns": asn_expect});
    std::fs::write(dir.join("ipdb-mini.expect.json"), serde_json::to_string_pretty(&doc)? + "\n")?;
    eprintln!("fixture written to {}", dir.display());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::reputation;

    #[test]
    fn feed_reputation() {
        assert_eq!(reputation(0, 0), None);
        assert_eq!(reputation(3, 0), None, "three passes are not yet enough at the 10% bound");
        assert_eq!(reputation(12, 0), Some(true));
        assert_eq!(reputation(1, 5), Some(false));
        assert_eq!(reputation(10, 2), None);
    }
}
