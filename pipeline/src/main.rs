//! ipdb — build, inspect and verify isup.today IP database files.
//!
//!   ipdb build   --src DIR --out FILE --stats FILE [--open-data] [--block BYTES]
//!   ipdb lookup  FILE IP...
//!   ipdb verify  FILE --golden FILE --stats FILE [--previous FILE] [--max-bytes N]
//!   ipdb fixture DIR

use anyhow::{bail, ensure, Context, Result};
use ipdb::format::{self, Reader, DEFAULT_BLOCK};
use ipdb::{assemble, lookup_json, path, sources, Claims};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("build") => build(&args[1..]),
        Some("lookup") => lookup(&args[1..]),
        Some("verify") => verify(&args[1..]),
        Some("fixture") => fixture(&args[1..]),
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
}

// Every source is required: a missing file fails the build so a partial database is never published.
const SOURCES: &[Source] = &[
    Source { name: "iana-ipv4-special", file: "iana-ipv4-special-registry.csv", license: "IANA, public" },
    Source { name: "iana-ipv6-special", file: "iana-ipv6-special-registry.csv", license: "IANA, public" },
    Source { name: "delegated-afrinic", file: "delegated-afrinic-extended-latest", license: "AFRINIC statistics, public" },
    Source { name: "delegated-apnic", file: "delegated-apnic-extended-latest", license: "APNIC statistics, public" },
    Source { name: "delegated-arin", file: "delegated-arin-extended-latest", license: "ARIN statistics, public" },
    Source { name: "delegated-lacnic", file: "delegated-lacnic-extended-latest", license: "LACNIC statistics, public" },
    Source { name: "delegated-ripencc", file: "delegated-ripencc-extended-latest", license: "RIPE NCC statistics, public" },
    Source { name: "aws-ip-ranges", file: "aws-ip-ranges.json", license: "AWS published ranges" },
    Source { name: "gcp-cloud", file: "gcp-cloud.json", license: "Google published ranges" },
    Source { name: "oracle-public-ip-ranges", file: "oracle-public-ip-ranges.json", license: "Oracle published ranges" },
    Source { name: "cloudflare-ips-v4", file: "cloudflare-ips-v4.txt", license: "Cloudflare published ranges" },
    Source { name: "cloudflare-ips-v6", file: "cloudflare-ips-v6.txt", license: "Cloudflare published ranges" },
    Source { name: "fastly-public-ip-list", file: "fastly-public-ip-list.json", license: "Fastly published ranges" },
];

fn read(dir: &Path, file: &str) -> Result<String> {
    std::fs::read_to_string(dir.join(file)).with_context(|| format!("reading source {file}"))
}

fn now() -> u32 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as u32).unwrap_or(0)
}

fn build(args: &[String]) -> Result<()> {
    let src = PathBuf::from(required(args, "--src")?);
    let out = PathBuf::from(required(args, "--out")?);
    let stats_path = PathBuf::from(required(args, "--stats")?);
    let block: usize = option(args, "--block").map(|b| b.parse()).transpose()?.unwrap_or(DEFAULT_BLOCK);
    let open_data = args.iter().any(|a| a == "--open-data");

    let mut source_stats = Vec::new();
    for source in SOURCES {
        let bytes = std::fs::read(src.join(source.file)).with_context(|| format!("reading source {}", source.file))?;
        ensure!(!bytes.is_empty(), "source {} is empty", source.file);
        source_stats.push(json!({
            "name": source.name, "bytes": bytes.len(), "license": source.license,
            "sha256": format!("{:x}", Sha256::digest(&bytes)),
        }));
    }

    let mut claims = Claims::default();
    for file in ["iana-ipv4-special-registry.csv", "iana-ipv6-special-registry.csv"] {
        let parsed = sources::iana_special(&read(&src, file)?);
        ensure!(!parsed.is_empty(), "{file} has no prefixes");
        claims.registry.extend(parsed);
    }
    let mut delegated_counts = BTreeMap::new();
    for rir in ["afrinic", "apnic", "arin", "lacnic", "ripencc"] {
        let file = format!("delegated-{rir}-extended-latest");
        let parsed = sources::delegated(&read(&src, &file)?)?;
        ensure!(parsed.len() > 1000, "{file} has only {} address rows", parsed.len());
        delegated_counts.insert(rir, parsed.len());
        claims.registry.extend(parsed);
    }

    let mut cloud = sources::CloudRanges::default();
    let json_file = |file: &str| -> Result<Value> { Ok(serde_json::from_str(&read(&src, file)?)?) };
    let mut cloud_counts = BTreeMap::new();
    cloud_counts.insert("AWS", sources::aws(&mut cloud, &json_file("aws-ip-ranges.json")?));
    cloud_counts.insert("Google Cloud", sources::gcp(&mut cloud, &json_file("gcp-cloud.json")?));
    cloud_counts.insert("Oracle Cloud", sources::oracle(&mut cloud, &json_file("oracle-public-ip-ranges.json")?));
    cloud_counts.insert("Fastly", sources::fastly(&mut cloud, &json_file("fastly-public-ip-list.json")?));
    let cf = sources::plain_list(&mut cloud, "Cloudflare", &read(&src, "cloudflare-ips-v4.txt")?)
        + sources::plain_list(&mut cloud, "Cloudflare", &read(&src, "cloudflare-ips-v6.txt")?);
    cloud_counts.insert("Cloudflare", cf);
    for (provider, count) in &cloud_counts {
        ensure!(*count > 0, "no ranges parsed for {provider}");
    }
    let (cloud_claims, samples) = cloud.claims();
    claims.attributes.extend(cloud_claims);

    let created = now();
    let assembled = assemble(claims, open_data, created, block)?;
    let (v4, v6) = (assembled.inputs.v4.len(), assembled.inputs.v6.len());
    let built = format::write(assembled.inputs)?;
    std::fs::write(&out, &built.bytes)?;

    let stats = json!({
        "format": format::FORMAT, "buildId": built.build_id, "createdUnix": created, "bytes": built.bytes.len(),
        "indexRegionLen": built.index_region_len, "openData": open_data, "blockBytes": block,
        "v4Intervals": v4, "v6Intervals": v6,
        "registryEntries": assembled.reg_entries, "attributeEntries": assembled.attr_entries,
        "delegatedRows": delegated_counts, "cloudRanges": cloud_counts, "cloudSamples": samples,
        "sources": source_stats,
    });
    std::fs::write(&stats_path, serde_json::to_string_pretty(&stats)?)?;
    eprintln!("built {} ({} bytes, {} IPv4 / {} IPv6 intervals)", out.display(), built.bytes.len(), v4, v6);
    Ok(())
}

fn lookup(args: &[String]) -> Result<()> {
    let file = args.first().context("usage: ipdb lookup FILE IP...")?;
    let bytes = std::fs::read(file)?;
    let reader = Reader::open(&bytes)?;
    for ip in &args[1..] {
        println!("{}", lookup_json(&reader, ip)?);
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
        let ip = case["ip"].as_str().context("golden case without ip")?;
        let result = lookup_json(&reader, ip)?;
        for (dotted, expected) in case["expect"].as_object().context("golden case without expect")? {
            let actual = path(&result, dotted);
            if actual != expected {
                failures.push(format!("{ip}: {dotted} is {actual}, expected {expected}"));
            }
        }
    }
    for (provider, ips) in stats["cloudSamples"].as_object().into_iter().flatten() {
        for ip in ips.as_array().into_iter().flatten().filter_map(Value::as_str) {
            let result = lookup_json(&reader, ip)?;
            if path(&result, "network.cloud.provider") != &json!(provider) {
                // A more specific range of another provider may legitimately cover the sample; report, don't guess.
                failures.push(format!("{ip}: expected cloud provider {provider}, got {}", result["network"]));
            }
        }
    }
    if let Some(previous) = option(args, "--previous").filter(|p| Path::new(p).exists()) {
        let previous: Value = serde_json::from_str(&std::fs::read_to_string(previous)?)?;
        for key in ["v4Intervals", "v6Intervals", "registryEntries", "attributeEntries"] {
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
    let mut claims = Claims::default();
    claims.registry.extend(sources::iana_special(iana));
    claims.registry.extend(sources::delegated(&delegated)?);
    let mut cloud = sources::CloudRanges::default();
    cloud.add("AWS", "8.5.0.0/16", Some("us-east-1"), Some("EC2"));
    cloud.add("AWS", "8.5.7.0/24", Some("us-east-1"), Some("S3"));
    cloud.add("Cloudflare", "1.1.1.0/24", None, None);
    cloud.add("Google Cloud", "2a00:1001::/48", Some("europe-west3"), Some("Google Cloud"));
    claims.attributes.extend(cloud.claims().0);

    let assembled = assemble(claims, true, 1_800_000_000, 256)?;
    let built = format::write(assembled.inputs)?;
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join("ipdb-mini.bin"), &built.bytes)?;
    let reader = Reader::open(&built.bytes)?;
    let ips = [
        "0.0.0.0", "1.1.1.1", "1.1.0.255", "8.0.0.0", "8.5.0.1", "8.5.7.9", "8.5.8.0", "8.199.255.255", "8.200.0.0",
        "10.20.30.40", "255.255.255.255", "::", "2001:db8::1", "2a00:1000::1", "2a00:1001::5", "2a00:1001:0:1::1",
        "2a00:10c7:ffff::1", "2a00:10c8::", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    ];
    let expect: Vec<Value> = ips.iter().map(|ip| lookup_json(&reader, ip)).collect::<Result<_>>()?;
    let doc = json!({"indexRegionLen": built.index_region_len, "bytes": built.bytes.len(), "lookups": expect});
    std::fs::write(dir.join("ipdb-mini.expect.json"), serde_json::to_string_pretty(&doc)? + "\n")?;
    eprintln!("fixture written to {}", dir.display());
    Ok(())
}
